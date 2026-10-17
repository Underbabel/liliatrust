// ---------- SLA: a ticket still "Nouveau" without a firm after 48 h ----------
window.SLA_MS = 48 * 3600 * 1000;
window.slaOverdue = c => c.s === 'Nouveau' && !c.firmId && !!c.createdAt && (Date.now() - new Date(c.createdAt).getTime()) > window.SLA_MS;
window.slaHours = c => Math.floor((Date.now() - new Date(c.createdAt).getTime()) / 3600000);
window.slaBadge = c => window.slaOverdue(c) ? ` <span class="badge r" title="Aucune prise en charge depuis ${window.slaHours(c)} h (délai : 48 h)">⏰ +48 h</span>` : '';
window.runSla = async function() {
  if (!window.currentUser || !window.isStaff() || !window.supabaseClient) return;
  try {
    const { data, error } = await window.supabaseClient.rpc('sla_check');
    if (error) throw error;
    if (Number(data) > 0) window.loadNotifications();
  } catch (e) { console.warn('SLA check unavailable:', e.message || e); }
};
setInterval(() => { if (window.currentUser && window.isStaff()) window.runSla(); }, 15 * 60 * 1000);

