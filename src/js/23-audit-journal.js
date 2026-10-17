// ---------- audit journal: filters + export ----------
window.AUDIT_TYPES = [
  ['Connexion / session', /^(Connexion|Déconnexion)/i],
  ['Conformité et données', /anonymis|effacé|consentement|conservation|paramètres légaux|conditions d/i],
  ['Pièces jointes', /pièce jointe/i],
  ['Paiements et facturation', /paiement|relevé|facture|tarifs|clôture|abonnement/i],
  ['Utilisateurs et accès', /utilisateur|désactivation|réactivation|mot de passe|^modification de [^(]*\((admin|partner|agent)/i],
  ['Tickets et dossiers', /ticket|statut |dossier|société|cabinet|ajout |modification de /i],
  ['Incidents', /incident|workflow|déclaration/i],
  ['Recherches', /^recherche/i]
];
window.auditType = a => { const t = window.AUDIT_TYPES.find(x => x[1].test(a || '')); return t ? t[0] : 'Autre'; };
window._af = { from: '', to: '', user: '', role: '', type: '', q: '' };
window.auditFiltered = function() {
  const f = window._af, q = f.q.trim().toLowerCase();
  return D.audit.filter(r =>
    (!f.user || r.name === f.user) && (!f.role || r.role === f.role) && (!f.type || r.type === f.type) &&
    (!q || (r.action + ' ' + r.name).toLowerCase().includes(q)));
};
window.auditPanelHtml = function() {
  const f = window._af;
  const names = [...new Set(D.audit.map(r => r.name))].sort((a, b) => a.localeCompare(b));
  const roles = [...new Set(D.audit.map(r => r.role).filter(Boolean))].sort();
  const opt = (arr, cur) => '<option value="">Tous</option>' + arr.map(x => `<option${x === cur ? ' selected' : ''}>${esc(x)}</option>`).join('');
  return `<div class="card">
    <h3>Journal d’audit</h3>
    <p class="note">Les événements incidents, dossiers, sociétés, paiements, factures et données personnelles sont enregistrés par la base de données. Le filtre de dates interroge la base (2 000 lignes au plus) ; les autres filtres s’appliquent aux lignes chargées.</p>
    <div class="f">
      <div><label>Du</label><input id="af-from" type="date" value="${esc(f.from)}"></div>
      <div><label>Au</label><input id="af-to" type="date" value="${esc(f.to)}"></div>
      <div><label>Utilisateur</label><select id="af-user">${opt(names, f.user)}</select></div>
      <div><label>Rôle</label><select id="af-role">${opt(roles, f.role)}</select></div>
      <div><label>Type d’action</label><select id="af-type">${opt([...window.AUDIT_TYPES.map(t => t[0]), 'Autre'], f.type)}</select></div>
      <div><label>Texte</label><input id="af-q" placeholder="Rechercher dans l’action…" value="${esc(f.q)}"></div>
    </div><br>
    <button onclick="window.applyAuditFilters(true)">Appliquer</button>
    <button class="sec" onclick="window.resetAuditFilters()">Réinitialiser</button>
    <button class="sec" id="af-export" onclick="window.exportAudit(this)">⬇ Exporter en Excel</button>
    <div id="audit-count" class="note" style="margin-top:8px"></div>
  </div>
  <div class="card tw"><div id="audit-box"><p class="mut">Chargement…</p></div></div>`;
};
window.applyAuditFilters = function(reload) {
  const f = window._af, g = id => ($(id) ? $(id).value : '');
  const was = f.from + '|' + f.to;
  f.from = g('af-from'); f.to = g('af-to'); f.user = g('af-user'); f.role = g('af-role'); f.type = g('af-type'); f.q = g('af-q');
  if (reload && was !== f.from + '|' + f.to) window.loadAudit(); else window.renderAudit();
};
window.resetAuditFilters = function() { window._af = { from: '', to: '', user: '', role: '', type: '', q: '' }; window.loadAudit(); };
window.renderAudit = function() {
  const box = $('audit-box');
  if (!box) return;
  const rows = window.auditFiltered(), shown = rows.slice(0, 400);
  const cnt = $('audit-count');
  if (cnt) cnt.textContent = rows.length + ' ligne(s) sur ' + D.audit.length + ' chargée(s)' + (rows.length > shown.length ? ' · affichage des ' + shown.length + ' plus récentes (l’export contient tout)' : '');
  box.innerHTML = `<table><tr><th>Date</th><th>Utilisateur</th><th>Rôle</th><th>Type</th><th>Action</th></tr>${shown.map(a =>
    `<tr><td>${esc(a.h)}</td><td>${esc(a.name)}</td><td>${esc(a.role || '')}</td><td><span class="badge n">${esc(a.type)}</span></td><td class="wrap">${esc(a.action)}</td></tr>`).join('') || '<tr><td colspan="5">Aucune entrée.</td></tr>'}</table>`;
};
window.loadAudit = async function() {
  if (!window.supabaseClient || !window.isAdmin()) return;
  const f = window._af;
  let q = window.supabaseClient.from('audit_log').select('*').order('created_at', { ascending: false });
  if (f.from) q = q.gte('created_at', new Date(f.from + 'T00:00:00').toISOString());
  if (f.to) q = q.lte('created_at', new Date(f.to + 'T23:59:59.999').toISOString());
  const { data, error } = await q.limit(2000);
  if (error) { console.error('Audit load failed:', error); window.toast('Journal d’audit indisponible : ' + error.message, 7000); return; }
  D.audit = (data || []).map(r => ({ id: r.id, at: r.created_at, h: window.fmtDt(r.created_at), name: r.user_name || 'Système', role: r.user_role || '', action: r.action, type: window.auditType(r.action) }));
  if (window._adminTab === 'audit' && $('v') && window.currentUser) $('v').innerHTML = window.V.admin();
  window.renderAudit();
};
window.exportAudit = async function(btn) {
  const rows = window.auditFiltered();
  if (!rows.length) { window.toast('Aucune ligne à exporter.'); return; }
  if (btn) btn.disabled = true;
  await window.exportRows('journal-audit-' + window.todayStamp(), 'Journal d’audit',
    ['Date', 'Utilisateur', 'Rôle', 'Type', 'Action'], rows.map(r => [r.h, r.name, r.role, r.type, r.action]));
  window.log('Export du journal d’audit (' + rows.length + ' lignes)');
  if (btn) btn.disabled = false;
};

