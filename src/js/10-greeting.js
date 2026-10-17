// ---------- greeting (top left): time of day + what needs attention for this role ----------
window.FINAL_TICKET = ['Résolu', 'Clôturé', 'Payé', 'Échec / clôturé'];
window.greetingParts = function() {
  const u = window.currentUser; if (!u) return null;
  const me = u.id, allInc = D.clients.flatMap(c => c.inc);
  const pend = allInc.flatMap(i => i.decls.filter(d => d.status === 'En attente').map(d => ({ d, i })));
  const chips = [];
  const n = (k, one, many) => k + ' ' + (k > 1 ? many : one);
  if (u.role === 'ADMIN' || u.role === 'AGENT') {
    const free = D.cases.filter(c => !c.firmId && !window.FINAL_TICKET.includes(c.s));
    if (pend.length) chips.push({ ic: '💬', t: n(pend.length, 'paiement déclaré à vérifier', 'paiements déclarés à vérifier'), go: 'inc' });
    if (free.length) chips.push({ ic: '📂', t: n(free.length, 'dossier à prendre en charge', 'dossiers à prendre en charge'), go: free.filter(c => c.k === 'Juridique').length >= free.length / 2 ? 'Juridique' : 'Recouvrement' });
    const late = D.cases.filter(window.slaOverdue);
    if (late.length) chips.push({ ic: '⏰', t: n(late.length, 'dossier sans prise en charge depuis plus de 48 h', 'dossiers sans prise en charge depuis plus de 48 h'), go: late.filter(c => c.k === 'Juridique').length >= late.length / 2 ? 'Juridique' : 'Recouvrement' });
    if (u.role === 'ADMIN' && window.B && window.B.overview) {
      const due = window.B.overview.reduce((a, x) => a + Number(x.payable || 0), 0);
      if (due > 0) chips.push({ ic: '🧾', t: 'Facturation en cours : ' + window.mad(due), go: 'dash' });
    }
  } else {
    const mine = allInc.filter(i => i.declarantId === me && !['Régularisé', 'Rejeté'].includes(i.workflow));
    const myClients = new Set(allInc.filter(i => i.declarantId === me).map(i => i.clientId));
    const tk = D.ticketStatus.filter(t => myClients.has(t.client_id) && !window.FINAL_TICKET.includes(t.status));
    if (mine.length) chips.push({ ic: '⚑', t: n(mine.length, 'incident suivi', 'incidents suivis'), go: 'inc' });
    if (tk.length) chips.push({ ic: '⚖', t: n(tk.length, 'ticket en cours', 'tickets en cours'), go: 'clients' });
    const mp = pend.filter(x => x.d.by === me).length;
    if (mp) chips.push({ ic: '⏳', t: n(mp, 'paiement en attente de vérification', 'paiements en attente de vérification'), go: 'inc' });
    if (window.B && window.B.preview && Number(window.B.preview.payable) > 0) chips.push({ ic: '🧾', t: 'À régler : ' + window.mad(window.B.preview.payable), go: 'dash' });
  }
  return chips;
};
window.renderGreeting = function() {
  const box = $('greet'); const u = window.currentUser;
  if (!box || !u) return;
  const hr = new Date().getHours();
  const [ic, hello] = hr < 12 ? ['☀️', 'Bonjour'] : hr < 18 ? ['🌤️', 'Bon après-midi'] : ['🌙', 'Bonsoir'];
  const first = String(u.name || u.email || '').trim().split(/\s+/)[0];
  const chips = window.greetingParts() || [];
  box.innerHTML = `<div class="g-hello"><span class="g-ic">${ic}</span> ${hello}, <b>${esc(first)}</b> <span class="g-wave">👋</span></div>
    <div class="g-sub">${chips.length
      ? chips.map(c => `<a class="g-chip" tabindex="0" data-go="${esc(c.go)}" onclick="window.go(this.dataset.go)"><i>${c.ic}</i>${esc(c.t)}</a>`).join('')
      : '<span class="g-ok">✨ Tout est à jour, aucune action en attente.</span>'}</div>`;
};
setInterval(() => { if (window.currentUser) window.renderGreeting(); }, 60000);

window.go = function(p, q) {
  if (!window.currentUser) { window.toast('Veuillez vous connecter.'); return; }
  if (p === 'admin' && !window.isAdmin()) { window.toast('Accès réservé aux administrateurs.'); return; }
  if ((p === 'Juridique' || p === 'Recouvrement') && !window.isStaff()) { window.toast('Section réservée aux administrateurs et agents.'); return; }
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.dataset.p == p));
  const container = $('v');
  if (container && window.V[p]) {
    container.innerHTML = window.V[p](q);
    if (p == 'verif') window.tab('c');
    if (p == 'clients' && q) window.log('Recherche client : ' + q);
    if (p == 'inc') window.renderIncList();
    if (p == 'admin') window.adminAfter();
  }
  window.renderGreeting();
};
window.openModal = function(title, html, wide) {
  $('modal-title').textContent = title;
  $('modal-body').innerHTML = html;
  $('modal-content').style.maxWidth = wide ? '980px' : '520px';
  $('modal-overlay').style.display = 'grid';
};
window.closeModal = function() {
  const o = $('modal-overlay');
  if (o) { o.style.display = 'none'; $('modal-body').innerHTML = ''; }
};
// Collapsible cards: state kept in memory (and in the browser when allowed) so that re-renders keep it
window._cc = {};
window.ccOpen = k => {
  let v = window._cc[k];
  if (v === undefined) { try { v = window.sessionStorage.getItem('lt-cc-' + k); } catch (e) {} }
  return v === '0' ? '' : 'open';
};
window.ccSave = el => {
  const k = el.dataset.k, v = el.open ? '1' : '0';
  window._cc[k] = v;
  try { window.sessionStorage.setItem('lt-cc-' + k, v); } catch (e) {}
};
window.ccAttr = k => `class="card cc" data-k="${k}" ${window.ccOpen(k)} ontoggle="window.ccSave(this)"`;
// Dashboard directory: filter by business sector
window.dirIndustry = '';
window.dirPartners = () => D.users.filter(u => u.role === 'PARTNER' && u.active !== false);
window.dirOptions = () => {
  const inds = [...new Set(window.dirPartners().map(u => (u.industry || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
  if (window.dirIndustry && window.dirIndustry !== '__none' && !inds.includes(window.dirIndustry)) window.dirIndustry = '';
  const sel = v => (window.dirIndustry === v ? ' selected' : '');
  return `<option value=""${sel('')}>Tous les secteurs</option>` + inds.map(i => `<option value="${esc(i)}"${sel(i)}>${esc(i)}</option>`).join('')
    + (window.dirPartners().some(u => !(u.industry || '').trim()) ? `<option value="__none"${sel('__none')}>Non renseigné</option>` : '');
};
window.dirTable = () => {
  const f = window.dirIndustry;
  const list = window.dirPartners().filter(u => !f || (f === '__none' ? !(u.industry || '').trim() : (u.industry || '').trim() === f));
  return `<table>
    <tr><th>Nom du Partenaire</th><th>Secteur d’activité</th><th>Email</th><th>Téléphone</th><th>Adresse</th><th>Détails</th></tr>
    ${list.map(u => `
      <tr>
        <td><b>${esc(u.name)}</b> <span class="badge o">PARTNER</span></td>
        <td>${esc(u.industry || 'Non renseigné')}</td>
        <td><a href="mailto:${esc(u.email)}">${esc(u.email)}</a></td>
        <td>${esc(u.phone || 'N/A')}</td>
        <td>${esc(u.adresse || 'N/A')}</td>
        <td><button class="pinfo" title="Informations complètes" aria-label="Informations complètes" data-email="${esc(u.email)}" onclick="window.showPartnerInfo(this.dataset.email)">i</button></td>
      </tr>`).join('') || `<tr><td colspan="6">${f ? 'Aucun partenaire dans ce secteur.' : 'Aucun partenaire actif enregistré.'}</td></tr>`}
  </table>`;
};
window.renderDir = () => { const t = $('dir-table'); if (t) t.innerHTML = window.dirTable(); };
window.partnerLink = (name, email) =>
  `<a href="javascript:void(0)" class="lnk" data-email="${esc(email)}" onclick="window.showPartnerInfo(this.dataset.email)">${esc(name || 'Réseau LiliaTrust')}</a>`;
window.safeUrl = u => /^https?:\/\/[^\s]+$/i.test(String(u || '')) ? String(u) : '';
window.safeLogo = d => /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(String(d || '')) ? String(d) : '';
window.showPartnerInfo = function(email) {
  const p = D.users.find(u => u.email === email) || { name: 'Partenaire Réseau', email: email || '' };
  const logo = window.safeLogo(p.logo), web = window.safeUrl(p.website);
  const mail = p.contactEmail || p.email;
  window.openModal('Informations du Partenaire (Déclarant)', `
    <div style="display:flex;gap:14px;align-items:center;margin-bottom:10px">
      ${logo ? `<img class="plogo" src="${esc(logo)}" alt="Logo">` : ''}
      <div><b style="font-size:1.05rem">${esc(p.name)}</b><br><span class="mut">${esc(p.industry || 'Secteur non renseigné')}</span></div>
    </div>
    <p><b>Site web :</b> ${web ? `<a href="${esc(web)}" target="_blank" rel="noopener noreferrer">${esc(web)}</a>` : 'Non renseigné'}</p>
    <p><b>Description de l’activité :</b></p>
    <p style="white-space:pre-wrap;margin-top:0">${esc(p.description || 'Non renseignée')}</p>
    <p><b>Email :</b> <a href="mailto:${esc(mail)}">${esc(mail)}</a></p>
    <p><b>Téléphone :</b> ${p.phone ? `<a href="tel:${esc(p.phone)}">${esc(p.phone)}</a>` : 'Non renseigné'}</p>
    <p><b>Adresse :</b> ${esc(p.adresse || 'Non renseignée')}</p>`);
};

window.fnError = async function(error, data, fname) {
  if (data && data.error) return data.error;
  const ctx = error && error.context;
  if (ctx && ctx.status === 404) return `La fonction Edge « ${fname} » n’est pas déployée dans Supabase.`;
  if (ctx && (ctx.status === 401 || ctx.status === 403)) return 'Accès refusé par Supabase (JWT). Reconnectez-vous ou désactivez « Verify JWT » sur la fonction.';
  if (ctx && typeof ctx.json === 'function') {
    try { const b = await ctx.json(); if (b && (b.error || b.message)) return b.error || b.message; } catch (e) {}
  }
  if (error && error.name === 'FunctionsFetchError') return `Fonction « ${fname} » injoignable (réseau ou CORS).`;
  return (error && error.message) || 'Erreur inconnue.';
};

function bars(o) { const mx = Math.max(1, ...Object.values(o)); return Object.entries(o).map(([k,v])=>`<div class="bar"><span style="width:130px" class="mut">${esc(k)}</span><i style="width:${v/mx*60}%"></i><b>${v}</b></div>`).join(''); }

