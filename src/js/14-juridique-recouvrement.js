// ---------- Juridique / Recouvrement: tickets, firms, assignment ----------
window.casesView = function(kind) {
  const L = window.CASE_LABEL[kind];
  const admin = window.isAdmin();
  const cases = D.cases.filter(c => c.k === kind);
  const firms = D.firms.filter(f => f.kind === kind && (f.active || admin));
  const activeFirms = D.firms.filter(f => f.kind === kind && f.active);
  const editable = cases.filter(window.canEditCase);
  const firmCell = c => {
    const f = c.firm;
    if (!f) return '<span class="mut"><em>Non assigné</em></span>';
    return `<b>${esc(f.name)}</b><br><small class="mut">${esc([f.phone1, f.phone2].filter(Boolean).join(' / '))}</small><br><small class="mut">${esc(f.email || '')}</small>${c.assignedByName ? `<br>${window.byAgent(c) ? `<span class="agent-tag">👤 Agent : ${esc(c.assignedByName)}</span>` : `<small class="mut">Pris en charge par : ${esc(c.assignedByName)}</small>`}` : ''}`;
  };
  return `<h2>${L.title}</h2>
    <div class="card tw">
      <table>
        <tr><th>Dossier</th><th>Client</th><th>Montant</th><th>Statut</th><th>${esc(L.Firm)} assigné(e)</th><th>Initié par</th></tr>
        ${cases.map(c => `
          <tr class="${window.byAgent(c) ? 'by-agent' : ''}${window.isOwner(c) ? ' mine' : ''}${window.slaOverdue(c) ? ' sla-late' : ''}">
            <td><a href="javascript:void(0)" class="lnk" data-id="${esc(c.id)}" title="Consulter le dossier" onclick="window.viewCase(this.dataset.id)">${esc(c.n)}</a>${window.urgBadge(c)}${window.slaBadge(c)}${c.ownerName ? `<br><small class="mut"><span>Responsable</span> : ${esc(c.ownerName)}</small>` : ''}</td>
            <td>${esc(c.c)}</td>
            <td>${window.mad(c.m)}</td>
            <td><select ${window.canChangeStatus(c) ? '' : 'disabled'} title="${window.canChangeStatus(c) ? '' : (window.canEditCase(c) ? 'Assignez d’abord le dossier à une société' : 'Réservé à l’administrateur et à l’agent qui a pris en charge le dossier')}" onchange="window.setS('${esc(c.id)}',this.value)">${window.ST[kind].map(s => `<option${s === c.s ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select></td>
            <td class="wrap">${firmCell(c)}</td>
            <td><small class="mut">${esc(c.initiator)}</small></td>
          </tr>`).join('') || `<tr><td colspan="6">Aucun dossier ${kind === 'Juridique' ? 'juridique' : 'de recouvrement'} ouvert.</td></tr>`}
      </table>
      <p class="note"><span class="agent-tag">👤 Agent</span> Les lignes surlignées sont les dossiers pris en charge par un agent${window.currentUser.role === 'AGENT' ? ' ; la barre plus marquée indique vos propres dossiers' : ''}.</p>
      <p class="note">Cliquez sur un numéro de dossier pour consulter les données de l’incident et les exporter en PDF. Les dossiers sont ouverts par les administrateurs et les partenaires, et traités par les administrateurs et les agents. Premier arrivé, premier servi : l’agent qui assigne un dossier à une société en devient le responsable ; il peut alors modifier son statut à tout moment, y compris après l’assignation, et garde la main sur le workflow des incidents de ce client.</p>
    </div>

    <details ${window.ccAttr('assign-' + kind)}>
      <summary><h3>Assigner un dossier à un(e) ${esc(L.firm)}</h3></summary>
      ${editable.length ? `
        <div class="f">
          <div><label>Dossier</label><select id="as-case-${kind}" onchange="window.syncAssign('${kind}')">${editable.map(c => `<option value="${esc(c.id)}">${esc(c.n)} · ${esc(c.c)}</option>`).join('')}</select></div>
          <div><label>${esc(L.Firm)}</label><select id="as-firm-${kind}">
            <option value="">— Aucun(e) (retirer l’assignation) —</option>
            ${activeFirms.map(f => `<option value="${esc(f.id)}">${esc(f.name)}</option>`).join('')}</select></div>
        </div>
        ${activeFirms.length ? '' : `<p class="note">Aucun(e) ${esc(L.firm)} enregistré(e) : ajoutez-en un(e) ci-dessous.</p>`}
        <br><button onclick="window.assignFirm('${kind}', this)">Assigner</button>`
      : `<p class="mut">Vous n’avez aucun dossier ${kind === 'Juridique' ? 'juridique' : 'de recouvrement'} à gérer (les dossiers non assignés ou déjà pris en charge par vous apparaissent ici ; l’administrateur voit tous les dossiers).</p>`}
    </details>

    ${admin ? window.reassignCardHtml(kind, cases) : ''}

    <details ${window.ccAttr('firms-' + kind)}>
      <summary><h3>${esc(L.firms)}</h3></summary>
      <div class="tw"><table>
        <tr><th>Nom</th><th>Téléphone(s)</th><th>Email</th><th>Adresse</th><th>Dossiers</th>${admin ? '<th>Actions</th>' : ''}</tr>
        ${firms.map(f => `<tr class="${f.active ? '' : 'inactive'}">
          <td><b>${esc(f.name)}</b>${f.active ? '' : ' <span class="badge n">Inactif</span>'}</td>
          <td>${esc([f.phone1, f.phone2].filter(Boolean).join(' / ') || 'N/A')}</td>
          <td>${f.email ? `<a href="mailto:${esc(f.email)}">${esc(f.email)}</a>` : 'N/A'}</td>
          <td class="wrap">${esc(f.adresse || 'N/A')}</td>
          <td>${D.cases.filter(c => c.firmId === f.id).length}</td>
          ${admin ? `<td>
            <button class="sec sm" data-id="${esc(f.id)}" onclick="window.openFirmEdit(this.dataset.id)">Modifier</button>
            <button class="${f.active ? 'ko' : ''} sm" data-id="${esc(f.id)}" onclick="window.toggleFirm(this.dataset.id)">${f.active ? 'Désactiver' : 'Réactiver'}</button>
          </td>` : ''}
        </tr>`).join('') || `<tr><td colspan="${admin ? 6 : 5}">Aucun(e) ${esc(L.firm)} enregistré(e).</td></tr>`}
      </table></div>
    </details>

    <details class="card">
      <summary>➕ Ajouter un(e) ${esc(L.firm)}</summary>
      <div class="f">${window.firmFields('fa-' + kind, null)}</div>
      <p class="note">Tous les champs marqués * sont obligatoires. Seul un administrateur peut modifier ou désactiver une fiche ensuite.</p>
      <br><button onclick="window.addFirm('${kind}', this)">Enregistrer</button>
    </details>`;
};

window.firmFields = (p, f) => `
  <div><label>Nom *</label><input id="${p}-name" value="${esc(f ? f.name : '')}" placeholder="Nom de la société / du cabinet"></div>
  <div><label>Téléphone *</label><input id="${p}-phone1" value="${esc(f ? f.phone1 : '')}" placeholder="0522000000"></div>
  <div><label>Téléphone 2</label><input id="${p}-phone2" value="${esc(f ? f.phone2 : '')}" placeholder="0600000000"></div>
  <div><label>Email *</label><input id="${p}-email" type="email" value="${esc(f ? f.email : '')}" placeholder="contact@societe.ma"></div>
  <div style="grid-column:1 / -1"><label>Adresse *</label><input id="${p}-adresse" value="${esc(f ? f.adresse : '')}" placeholder="Rue, Ville"></div>`;
window.readFirm = function(p) {
  const f = { name: val(p + '-name'), phone1: val(p + '-phone1'), phone2: val(p + '-phone2'), email: val(p + '-email').toLowerCase(), adresse: val(p + '-adresse') };
  if (!f.name || !f.phone1 || !f.email || !f.adresse) return { error: 'Veuillez remplir le nom, le téléphone, l’email et l’adresse.' };
  if (!isEmail(f.email)) return { error: 'Email invalide.' };
  return { firm: f };
};
window.addFirm = async function(kind, btn) {
  const r = window.readFirm('fa-' + kind);
  if (r.error) { window.toast(r.error, 5000); return; }
  if (btn) { btn.disabled = true; btn.textContent = 'Enregistrement…'; }
  try {
    const { error } = await window.supabaseClient.from('firms').insert({ kind, ...r.firm, phone2: r.firm.phone2 || null });
    if (error) {
      window.toast(error.code === '23505' ? 'Cette société existe déjà.' : 'Ajout refusé : ' + error.message, 7000);
      return;
    }
    await window.loadData();
    window.toast('Enregistré : ' + r.firm.name);
    window.go(kind);
  } finally { if (btn) { btn.disabled = false; btn.textContent = 'Enregistrer'; } }
};
window.openFirmEdit = function(id) {
  const f = D.firms.find(x => x.id === id);
  if (!f || !window.isAdmin()) return;
  window.openModal('Modifier : ' + f.name, `<div class="f">${window.firmFields('fe', f)}</div><br><button data-id="${esc(f.id)}" onclick="window.saveFirm(this.dataset.id, this)">Enregistrer</button>`);
};
window.saveFirm = async function(id, btn) {
  const r = window.readFirm('fe');
  if (r.error) { window.toast(r.error, 5000); return; }
  if (btn) btn.disabled = true;
  const { data, error } = await window.supabaseClient.from('firms').update({ ...r.firm, phone2: r.firm.phone2 || null }).eq('id', id).select('id');
  if (btn) btn.disabled = false;
  if (error || !data || !data.length) { window.toast(error?.code === '23505' ? 'Ce nom existe déjà.' : 'Modification refusée' + (error ? ' : ' + error.message : ' (droits insuffisants).'), 7000); return; }
  window.closeModal();
  await window.loadData();
  window.toast('Fiche mise à jour.');
  const a = document.querySelector('nav a.on'); if (a) window.go(a.dataset.p);
};
window.toggleFirm = async function(id) {
  const f = D.firms.find(x => x.id === id);
  if (!f || !window.isAdmin()) return;
  if (f.active && !confirm(`Désactiver « ${f.name} » ? Elle ne pourra plus être choisie pour de nouveaux dossiers (les dossiers existants gardent leur assignation).`)) return;
  const { data, error } = await window.supabaseClient.from('firms').update({ active: !f.active }).eq('id', id).select('id');
  if (error || !data || !data.length) { window.toast('Modification refusée' + (error ? ' : ' + error.message : '.'), 7000); return; }
  await window.loadData();
  window.toast(f.active ? 'Société désactivée.' : 'Société réactivée.');
  window.go(f.kind);
};
window.syncAssign = function(kind) {
  const c = D.cases.find(x => x.id === ($('as-case-' + kind) || {}).value);
  const s = $('as-firm-' + kind);
  if (c && s) s.value = c.firmId && D.firms.some(f => f.id === c.firmId && f.active) ? c.firmId : '';
};
window.assignFirm = async function(kind, btn) {
  const caseId = ($('as-case-' + kind) || {}).value;
  const firmId = ($('as-firm-' + kind) || {}).value || null;
  const c = D.cases.find(x => x.id === caseId);
  if (!c) { window.toast('Choisissez un dossier.'); return; }
  if ((c.firmId || null) === firmId) { window.toast('Aucun changement.'); return; }
  if (btn) btn.disabled = true;
  // RLS: ADMIN, or an AGENT on an unassigned ticket (first come, first served) or on his own; a blocked update returns 0 rows
  const { data, error } = await window.supabaseClient.from('cases').update({ firm_id: firmId }).eq('id', caseId).select('id');
  if (btn) btn.disabled = false;
  if (error || !data || !data.length) {
    await window.loadData();
    window.toast('Assignation refusée' + (error ? ' : ' + error.message : ' : ce dossier est déjà pris en charge par un autre agent.'), 7000);
    return;
  }
  await window.loadData();
  window.toast(firmId ? 'Dossier assigné.' : 'Assignation retirée.');
  window.go(kind);
};

window.mk = async function(k, clientId){
  const cl = D.clients.find(x => x.id === clientId);
  const existing0 = D.cases.find(x => x.k === k && x.clientId === clientId);
  if (existing0 && window.isStaff()) { window.go(k); return; }
  if (!cl || !window.canOpenTicketsOn(cl)) { window.toast('Vous ne pouvez ouvrir un ticket que pour un client sur lequel vous avez déclaré un incident.', 6000); return; }
  const existing = D.cases.find(x => x.k === k && x.clientId === clientId);
  if (existing) {
    window.toast(`Un ticket ${k} existe déjà pour ce client.`);
    if (window.isStaff()) window.go(k);
    return;
  }
  // number, amount, status and initiator are set by the database (trigger), not by the browser
  const { data, error } = await window.supabaseClient.from('cases').insert({ kind: k, client_id: clientId }).select('n').single();
  if (error) {
    if (error.code === '23505') {   // unique (client, kind): someone created it meanwhile
      await window.loadData();
      window.toast(`Un ticket ${k} existe déjà pour ce client.`);
      if (window.isStaff()) window.go(k);
      return;
    }
    console.error('Case insert failed:', error);
    window.toast('Création du ticket refusée : ' + error.message, 7000);
    return;
  }
  await window.loadData();
  if (window.isStaff()) { window.toast('Ticket unique créé : ' + data.n); window.go(k); }
  else window.toast('Ticket ' + data.n + ' ouvert : il sera pris en charge par l’équipe LiliaTrust (administrateurs et agents).', 6000);
};

window.setS = async function(id, s){
  const item = D.cases.find(c => c.id === id);
  if (!item) return;
  // RLS lets only ADMIN or the ticket's handler update; a blocked update returns 0 rows without an error
  const { data, error } = await window.supabaseClient.from('cases').update({ status: s }).eq('id', id).select('id');
  if (error || !data || !data.length) {
    console.error('Case status update refused:', error);
    window.toast('Modification refusée par le serveur' + (error ? ' : ' + error.message : ' (droits insuffisants).'), 7000);
    await window.loadData();
    window.go(item.k);
    return;
  }
  await window.loadData();
  window.toast('Statut mis à jour et synchronisé');
};

