// ---------- notifications ----------
window.N = { list: [], unread: 0, known: null };
window.NOTIF_ICON = { incident_new: '🆕', workflow: '🔄', payment: '💰', file: '📎', payment_declared: '💬', ticket_new: '📂', ticket_status: '📌', ticket_firm: '🏢', statement: '🧾', rates: '💳', sla: '⏰', ticket_owner: '👤' };
window.renderBell = function() {
  const b = $('bell-count');
  if (N.unread > (N._last || 0)) N.seen = false;   // a new notification makes the bell shine again
  N._last = N.unread;
  const bb = $('bell-btn');
  if (bb) bb.classList.toggle('alert', !!N.unread && !N.seen);
  if (b) { b.style.display = N.unread ? 'block' : 'none'; b.textContent = ''; b.title = N.unread + ' notification(s) non lue(s)'; }
  document.title = (N.unread ? '• ' : '') + BASE_TITLE;
};
window.renderNotifList = function() {
  const box = $('notif-list');
  if (!box) return;
  box.innerHTML = N.list.length ? N.list.map(n => `
    <div class="np-item ${n.read_at ? '' : 'unread'}" data-id="${esc(n.id)}" onclick="window.openNotif(this.dataset.id)">
      <div class="np-ico">${window.NOTIF_ICON[n.kind] || '🔔'}</div>
      <div><div class="np-title">${esc(n.title)}</div><div class="np-msg">${esc(n.message)}</div><div class="np-time">${esc(window.fmtDt(n.created_at))}</div></div>
    </div>`).join('') : '<p class="mut" style="padding:16px">Aucune notification.</p>';
};
window.closeUserMenu = function() { const p = $('um-panel'); if (p) p.classList.remove('open'); const b = $('um-btn'); if (b) b.setAttribute('aria-expanded', 'false'); };
window.toggleUserMenu = function(ev) {
  if (ev) ev.stopPropagation();
  const p = $('um-panel'); if (!p) return;
  const open = !p.classList.contains('open');
  window.closeUserMenu();
  if (open) { p.classList.add('open'); $('um-btn').setAttribute('aria-expanded', 'true'); }
};
window.fillUserMenu = function() {
  const u = window.currentUser; if (!u) return;
  const ini = String(u.name || u.email || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  $('um-avatar').textContent = ini || '?';
  $('um-name').textContent = u.name || u.email;
  $('um-fullname').textContent = u.name || u.email;
  $('um-role').textContent = u.role;
};
document.addEventListener('click', e => { if (!e.target.closest || !e.target.closest('#usermenu')) window.closeUserMenu(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') window.closeUserMenu(); });
window.toggleNotif = function() {
  const p = $('notif-panel');
  const open = p.style.display === 'block';
  p.style.display = open ? 'none' : 'block';
  if (!open) { N.seen = true; window.renderBell(); window.renderNotifList(); window.loadNotifications(); }
};
window.loadNotifications = async function() {
  const c = window.supabaseClient;
  if (!c || !window.currentUser) return;
  try {
    if (!window._purged) { window._purged = true; await c.rpc('purge_old_notifications'); }   // read > 7 days / any > 60 days
    const [l, cnt] = await Promise.all([
      c.from('notifications').select('*').order('created_at', { ascending: false }).limit(40),
      c.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null)
    ]);
    if (l.error) { console.warn('Notifications unavailable:', l.error.message); return; }
    const list = l.data || [];
    // toast for notifications that arrived since the last poll (realtime already adds its own)
    if (N.known) {
      const fresh = list.filter(n => !N.known.has(n.id) && !n.read_at);
      if (fresh.length) window.toast('🔔 ' + fresh[0].title + ' : ' + fresh[0].message, 6000);
    }
    N.known = new Set(list.map(n => n.id));
    N.list = list;
    N.unread = cnt.error ? list.filter(n => !n.read_at).length : (cnt.count || 0);
    window.renderBell();
    if ($('notif-panel').style.display === 'block') window.renderNotifList();
  } catch (e) { console.warn('Notifications load failed:', e); }
};
// A notification arrived in real time
window.onNotif = async function(rec) {
  if (!rec || !window.currentUser || (N.known && N.known.has(rec.id))) return;
  if (!N.known) N.known = new Set();
  N.known.add(rec.id);
  N.list.unshift(rec);
  if (!rec.read_at) N.unread++;
  window.renderBell();
  if ($('notif-panel').style.display === 'block') window.renderNotifList();
  window.toast('🔔 ' + rec.title + ' : ' + rec.message, 6000);
  await window.loadData();   // keep incident / ticket data fresh without disturbing the current form
  if (rec.kind === 'statement' || rec.kind === 'rates') await window.loadBilling();
  const a = document.querySelector('nav a.on');
  if (a && a.dataset.p === 'dash') window.go('dash');
};
window.startNotifications = function() {
  window.stopNotifications();
  window.loadNotifications();
  const c = window.supabaseClient;
  if (c && c.channel) {
    try {
      window._notifCh = c.channel('notif-' + window.currentUser.id)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: 'user_id=eq.' + window.currentUser.id },
            p => window.onNotif(p.new))
        .subscribe();
    } catch (e) { console.warn('Realtime unavailable, polling only:', e); }
  }
  window._notifPoll = setInterval(window.loadNotifications, 60000);
};
window.stopNotifications = function() {
  clearInterval(window._notifPoll);
  if (window._notifCh && window.supabaseClient) { try { window.supabaseClient.removeChannel(window._notifCh); } catch (e) {} }
  window._notifCh = null;
  N.list = []; N.unread = 0; N.known = null;
  window.renderBell();
};
window.openNotif = async function(id) {
  const n = N.list.find(x => x.id === id);
  if (!n) return;
  $('notif-panel').style.display = 'none';
  if (!n.read_at) {
    n.read_at = new Date().toISOString();
    N.unread = Math.max(0, N.unread - 1);
    window.renderBell();
    window.supabaseClient.from('notifications').update({ read_at: n.read_at }).eq('id', id).then(() => {}, () => {});
  }
  if (n.kind === 'statement' || n.kind === 'rates') {
    window.go('dash');
    if (window.canSeeBilling()) window.openBilling();
  } else if (n.incident_id) {
    if (!window.findInc(n.incident_id)) await window.loadData();
    window.go('inc');
    window.viewIncidentDetail(n.incident_id);
  } else if (n.case_kind) {
    window.go(window.isStaff() ? n.case_kind : 'dash');
  }
};
window.markAllRead = async function() {
  const now = new Date().toISOString();
  const { error } = await window.supabaseClient.from('notifications').update({ read_at: now }).is('read_at', null);
  if (error) { window.toast('Action impossible : ' + error.message, 5000); return; }
  N.list.forEach(n => { if (!n.read_at) n.read_at = now; });
  N.unread = 0;
  window.renderBell(); window.renderNotifList();
};
window.clearReadNotifs = async function() {
  const { error } = await window.supabaseClient.rpc('clear_my_read_notifications');
  if (error) { window.toast('Action impossible : ' + error.message, 5000); return; }
  N.list = N.list.filter(n => !n.read_at);
  window.renderBell(); window.renderNotifList();
  window.toast('Notifications lues effacées.');
};
document.addEventListener('click', e => {
  const p = $('notif-panel');
  if (p && p.style.display === 'block' && !p.contains(e.target) && !e.target.closest('#bell-btn')) p.style.display = 'none';
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && window.currentUser) window.loadNotifications(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { window.closeModal(); const p = $('notif-panel'); if (p) p.style.display = 'none'; } });

