// ---------- SLA of "prise en charge": delay per ticket type and urgency (settings: Administration > Traitement des dossiers) ----------
// A ticket is "pending" until it is assigned to a firm. The delay (hours) is stored on the ticket by the database.
window.slaPending = c => c.s === 'Nouveau' && !c.firmId && !c.firstAssignedAt && !!c.createdAt;
window.slaElapsed = c => (Date.now() - new Date(c.createdAt).getTime()) / 3600000;
window.slaLimit = c => c.slaHours || 48;
window.slaRule = c => (D.slaRules || []).find(r => r.kind === c.k && r.urgency === c.urgency) || null;
window.slaOverdue = c => window.slaPending(c) && window.slaElapsed(c) > window.slaLimit(c);
window.slaReminder = c => {
  if (!window.slaPending(c) || window.slaOverdue(c)) return false;
  const r = window.slaRule(c);
  return window.slaElapsed(c) >= window.slaLimit(c) * ((r ? r.reminder_pct : 75) / 100);
};
window.slaHours = c => Math.floor(window.slaElapsed(c));
window.fmtHours = h => {
  if (h == null || isNaN(h)) return '—';
  const t = Math.round(Number(h) * 10) / 10;
  if (t < 48) return String(t).replace('.', ',') + ' h';
  const d = Math.floor(t / 24), r = Math.round(t - d * 24);
  return d + ' j' + (r ? ' ' + r + ' h' : '');
};
window.slaBadge = c => {
  if (window.slaOverdue(c)) return ` <span class="badge r" title="Aucune prise en charge depuis ${window.slaHours(c)} h (délai : ${window.slaLimit(c)} h)">⏰ +${window.slaLimit(c)} h</span>`;
  if (window.slaReminder(c)) return ` <span class="badge o" title="Délai bientôt atteint : ${window.slaHours(c)} h écoulées sur ${window.slaLimit(c)} h">⏰ ${Math.max(0, Math.ceil(window.slaLimit(c) - window.slaElapsed(c)))} h</span>`;
  return '';
};
window.urgBadge = c => c.urgency === 'Urgente' ? ' <span class="badge r">Urgent</span>' : '';
// Runs the same check as the scheduled server job, when a team member has the app open (the server job needs no session)
window.runSla = async function() {
  if (!window.currentUser || !window.isStaff() || !window.supabaseClient) return;
  try {
    const { data, error } = await window.supabaseClient.rpc('sla_check');
    if (error) throw error;
    if (Number(data) > 0) window.loadNotifications();
  } catch (e) { console.warn('SLA check unavailable:', e.message || e); }
};
setInterval(() => { if (window.currentUser && window.isStaff()) window.runSla(); }, 15 * 60 * 1000);
