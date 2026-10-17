// ---------- incidents ----------

window.renderIncForm = function() {
  const container = $('inc-container');
  if (!container) return;
  container.innerHTML = `
    <div class="card" style="border-top:4px solid var(--ac)">
      <h3>Déclarer un Nouvel Incident de Paiement</h3>
      <div class="f">
        <div><label>Type de client *</label><select id="inc-type-client"><option value="entreprise">Entreprise</option><option value="individu">Individu</option></select></div>
        <div><label>Raison sociale ou nom complet *</label><input id="inc-nom" placeholder="Nom du client" required></div>
        <div><label>ICE</label><input id="inc-ice" placeholder="002301100000041"></div>
        <div><label>RC / CNE *</label><input id="inc-rccne" placeholder="RC ou CNE" required></div>
        <div><label>Identifiant Fiscal (IF)</label><input id="inc-if" placeholder="IF si applicable"></div>
        <div><label>Ville & Adresse professionnelle *</label><input id="inc-adresse" placeholder="Ville, Adresse" required></div>
        <div><label>Téléphone</label><input id="inc-phone" placeholder="0600000000"></div>

        <div><label>Catégorie principale *</label><select id="inc-cat" onchange="window.updateSubCategories()">${Object.keys(window.INCIDENT_SUBS).map(k=>`<option value="${esc(k)}">${esc(k)}</option>`).join('')}</select></div>
        <div><label>Type précis d'incident *</label><select id="inc-subcat"></select></div>

        <div><label>Date de l'incident *</label><input id="inc-date" type="date" value="${new Date().toISOString().slice(0,10)}"></div>
        <div><label>Date d'échéance initiale *</label><input id="inc-echeance" type="date" onchange="window.calcRetard()"></div>
        <div><label>Nombre de jours de retard</label><input id="inc-retard" type="number" readonly value="0"></div>

        <div><label>Montant total (MAD) *</label><input id="inc-mtot" type="number" min="0" oninput="window.calcRest()"></div>
        <div><label>Montant déjà payé (MAD)</label><input id="inc-mpaye" type="number" min="0" value="0" oninput="window.calcRest()"></div>
        <div><label>Montant restant (MAD)</label><input id="inc-mrest" type="number" readonly style="font-weight:bold; color:var(--ko)"></div>

        <div><label>N° facture / chèque / LCN</label><input id="inc-num-ref" placeholder="N° de pièce"></div>
        <div><label>Pièces justificatives (PDF, JPG, PNG, WEBP, DOCX, XLSX · 10 Mo max · 5 fichiers)</label><input id="inc-file" type="file" multiple accept="${window.FILE_ACCEPT}"></div>
      </div>
      <br>
      <label class="mut">Description détaillée *</label>
      <textarea id="inc-desc" rows="3" placeholder="Contexte de l'impayé..."></textarea><br><br>
      <button onclick="window.submitIncidentDeclaration(this)">Soumettre la déclaration réseau</button>
    </div>`;
  window.updateSubCategories();
};

window.updateSubCategories = function() {
  const catSel = $('inc-cat'), subSel = $('inc-subcat');
  if (!catSel || !subSel) return;
  const subs = window.INCIDENT_SUBS[catSel.value] || [];
  subSel.innerHTML = subs.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
};
window.calcRetard = function() {
  const ech = $('inc-echeance').value, retField = $('inc-retard');
  if (!ech || !retField) return;
  retField.value = Math.max(0, Math.floor((new Date() - new Date(ech)) / 86400000));
};
window.calcRest = function() {
  const mTot = +$('inc-mtot').value || 0, mPaye = +$('inc-mpaye').value || 0, f = $('inc-mrest');
  if (f) f.value = Math.max(0, mTot - mPaye);
};

window.submitIncidentDeclaration = async function(btn) {
  const nom = val('inc-nom'), rcCne = val('inc-rccne'), adresse = val('inc-adresse');
  const mTot = +$('inc-mtot').value || 0, mPaye = +$('inc-mpaye').value || 0;
  const files = $('inc-file') ? Array.from($('inc-file').files) : [];

  if (!nom || !rcCne || !adresse || mTot <= 0) { window.toast('Veuillez remplir les champs obligatoires.'); return; }
  if (mPaye < 0 || mPaye > mTot) { window.toast('Le montant payé doit être compris entre 0 et le montant total.'); return; }
  const bad = window.checkFiles(files);
  if (bad) { window.toast(bad, 6000); return; }

  if (btn) { btn.disabled = true; btn.textContent = 'Envoi…'; }
  try {
    const client = await window.ensureClient({
      nom, typeEnt: $('inc-type-client').value, rcCne, ice: val('inc-ice'), ifFiscal: val('inc-if'), phone1: val('inc-phone'), adresse
    });
    if (!client) return;
    const created = await window.insertIncident(client, {
      cat: $('inc-cat').value, type: $('inc-subcat').value, mTot, mPaye,
      retard: +$('inc-retard').value || 0, ref: val('inc-num-ref'), desc: val('inc-desc'),
      d: $('inc-date').value, ech: $('inc-echeance').value, workflow: 'Soumis'
    });
    if (!created) return;
    let msg = 'Incident déclaré ! Réf : ' + created.ref;
    if (files.length) {
      const r = await window.uploadFiles(created.id, files);
      await window.loadData();
      msg += r.failed.length ? ` · ${r.ok} fichier(s) joint(s), échec : ${r.failed.join(' ; ')}` : ` · ${r.ok} fichier(s) joint(s)`;
      window.toast(msg, r.failed.length ? 9000 : 4000);
    } else window.toast(msg);
    window.renderIncList();
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Soumettre la déclaration réseau'; }
  }
};

window.setWorkflow = async function(id, value) {
  const inc = window.findInc(id);
  if (!inc || !window.WF.some(s => s.v === value) || inc.workflow === value) return;
  if (!window.canEditWorkflow(inc)) { window.toast('Vous ne pouvez pas modifier le workflow de cet incident.'); return; }
  // RLS only lets ADMIN (or the AGENT with an assigned ticket on this client) update; a blocked update returns 0 rows without an error
  const { data, error } = await window.supabaseClient.from('incidents').update({ workflow: value }).eq('id', id).select('id');
  if (error || !data || !data.length) {
    console.error('Workflow update refused:', error);
    window.toast('Modification refusée par le serveur' + (error ? ' : ' + error.message : ' (droits insuffisants).'), 7000);
    window.viewIncidentDetail(id);
    return;
  }
  await window.loadData();
  window.toast('Workflow mis à jour : ' + value);
  window.viewIncidentDetail(id);
};

window.recordPayment = async function(id, btn) {
  const inc = window.findInc(id);
  if (!inc || !window.isAdmin()) return;
  const amount = Math.round(parseFloat(String($('pay-amt').value).replace(',', '.')) * 100) / 100;
  if (!(amount > 0)) { window.toast('Saisissez un montant supérieur à zéro.'); return; }
  if (amount > inc.mRest) { window.toast('Le paiement dépasse le montant restant (' + window.mad(inc.mRest) + ').', 5000); return; }
  if (btn) { btn.disabled = true; btn.textContent = 'Enregistrement…'; }
  try {
    const { error } = await window.supabaseClient.rpc('record_payment', {
      p_incident: id, p_amount: amount, p_note: val('pay-note') || null, p_mark_regularise: $('pay-reg') ? $('pay-reg').checked : true
    });
    if (error) { window.toast('Paiement refusé : ' + error.message, 7000); return; }
    await window.loadData();
    window.toast('Paiement de ' + window.mad(amount) + ' enregistré.');
    window.viewIncidentDetail(id);
  } finally { if (btn) { btn.disabled = false; btn.textContent = 'Enregistrer le paiement'; } }
};

const isDeclarantPartner = inc => !!window.currentUser && window.currentUser.role === 'PARTNER' && inc.declarantId === window.currentUser.id;
// Payments the PARTNER says he made: the team is notified and an ADMIN turns them into recorded payments
window.declsHtml = function(inc) {
  const mine = isDeclarantPartner(inc), admin = window.isAdmin();
  const badge = s => `<span class="badge ${s === 'Confirmé' ? 'g' : s === 'Refusé' ? 'n' : 'o'}">${esc(s)}</span>`;
  const rows = inc.decls.map(d => {
    let act = '';
    if (d.status === 'En attente' && mine && d.by === currentUser.id)
      act = `<button class="sec sm" data-id="${esc(d.id)}" onclick="window.editDecl(this.dataset.id)">Modifier</button> <button class="ko sm" data-id="${esc(d.id)}" data-inc="${esc(inc.uid)}" onclick="window.deleteDecl(this)">Retirer</button>`;
    else if (d.status === 'En attente' && admin)
      act = `<button class="sm" data-id="${esc(d.id)}" data-inc="${esc(inc.uid)}" onclick="window.reviewDecl(this, true)">Confirmer</button> <button class="ko sm" data-id="${esc(d.id)}" data-inc="${esc(inc.uid)}" onclick="window.reviewDecl(this, false)">Refuser</button>`;
    return `<tr><td>${esc(d.h)}</td><td>${esc(d.paidOn || '—')}</td><td><b>${window.mad(d.amount)}</b></td><td>${esc(d.byName)}</td><td class="wrap">${esc(d.note)}</td><td>${badge(d.status)}${d.reviewer ? `<br><small class="mut">${esc(d.reviewer)}</small>` : ''}</td><td>${act}</td></tr>`;
  }).join('');
  return `<h4 style="margin:16px 0 6px">Paiements déclarés par le partenaire</h4>
    ${rows ? `<div class="tw"><table><tr><th>Déclaré le</th><th>Date du paiement</th><th>Montant</th><th>Par</th><th>Note</th><th>Statut</th><th></th></tr>${rows}</table></div>`
           : '<p class="mut">Aucune déclaration de paiement.</p>'}
    ${mine ? `<div class="f" style="margin-top:10px;align-items:end" id="decl-form">
        <div><label>Montant payé (MAD)</label><input id="pd-amt" type="number" min="0" step="0.01"></div>
        <div><label>Date du paiement</label><input id="pd-date" type="date"></div>
        <div><label>Note (facultatif)</label><input id="pd-note" placeholder="Virement du 12/10, chèque n° …"></div>
        <div><button onclick="window.saveDecl('${esc(inc.uid)}', this)" id="pd-btn">Déclarer le paiement</button></div>
      </div>
      <p class="note">Cette déclaration prévient l’équipe LiliaTrust, qui vérifie le paiement puis met à jour le statut. Ajoutez vos justificatifs ci-dessous.</p>`
      : (admin && inc.decls.some(d => d.status === 'En attente') ? '<p class="note">« Confirmer » enregistre le paiement déclaré (le workflow passe à « Régularisé » si l’incident est soldé).</p>' : '')}`;
};
window._declEdit = null;
window.editDecl = function(did) {
  const d = D.clients.flatMap(c => c.inc).flatMap(i => i.decls).find(x => x.id === did);
  if (!d) return;
  window._declEdit = did;
  $('pd-amt').value = d.amount; $('pd-date').value = d.paidOn; $('pd-note').value = d.note;
  $('pd-btn').textContent = 'Enregistrer la modification';
  $('decl-form').scrollIntoView({ block: 'center' });
};
window.saveDecl = async function(incUid, btn) {
  const inc = window.findInc(incUid);
  if (!inc || !isDeclarantPartner(inc)) return;
  const amount = Math.round(parseFloat(String($('pd-amt').value).replace(',', '.')) * 100) / 100;
  if (!(amount > 0)) { window.toast('Saisissez un montant supérieur à zéro.'); return; }
  if (amount > inc.mTot) { window.toast('Le montant dépasse le montant total de l’incident (' + window.mad(inc.mTot) + ').', 5000); return; }
  const payload = { amount, paid_on: $('pd-date').value || null, note: val('pd-note') || null };
  btn.disabled = true;
  try {
    const q = window._declEdit
      ? window.supabaseClient.from('payment_declarations').update(payload).eq('id', window._declEdit).select('id')
      : window.supabaseClient.from('payment_declarations').insert({ ...payload, incident_id: incUid }).select('id');
    const { data, error } = await q;
    if (error || !data || !data.length) { window.toast('Déclaration refusée' + (error ? ' : ' + error.message : ' (déjà traitée ?).'), 7000); return; }
    const edited = !!window._declEdit; window._declEdit = null;
    await window.loadData();
    window.toast(edited ? 'Déclaration modifiée, l’équipe est prévenue.' : 'Paiement déclaré : l’équipe LiliaTrust est prévenue.', 4000);
    window.viewIncidentDetail(incUid);
  } finally { btn.disabled = false; }
};
window.deleteDecl = async function(btn) {
  const { data, error } = await window.supabaseClient.from('payment_declarations').delete().eq('id', btn.dataset.id).select('id');
  if (error || !data || !data.length) { window.toast('Retrait refusé' + (error ? ' : ' + error.message : ' (déjà traitée ?).'), 6000); return; }
  window._declEdit = null;
  await window.loadData();
  window.toast('Déclaration retirée.');
  window.viewIncidentDetail(btn.dataset.inc);
};
window.reviewDecl = async function(btn, approve) {
  if (!window.isAdmin()) return;
  btn.disabled = true;
  const { error } = await window.supabaseClient.rpc('review_payment_declaration', { p_id: btn.dataset.id, p_approve: approve, p_mark_regularise: true });
  btn.disabled = false;
  if (error) { window.toast('Traitement refusé : ' + error.message, 7000); return; }
  await window.loadData();
  window.toast(approve ? 'Paiement confirmé et enregistré.' : 'Déclaration refusée.');
  window.viewIncidentDetail(btn.dataset.inc);
};
window.removeFile = async function(btn) {
  const c = window.supabaseClient;
  const { data, error } = await c.from('incident_files').delete().eq('id', btn.dataset.id).select('id');
  if (error || !data || !data.length) { window.toast('Retrait refusé' + (error ? ' : ' + error.message : '.'), 6000); return; }
  try { await c.storage.from('incident-files').remove([btn.dataset.path]); } catch (e) {}
  await window.loadData();
  window.toast('Pièce retirée.');
  window.viewIncidentDetail(btn.dataset.inc);
};

window.viewIncidentDetail = function(id) {
  const inc = window.findInc(id);
  const container = $('inc-container');
  if (!inc || !container) return;
  const admin = window.isAdmin();
  const canWf = window.canEditWorkflow(inc);
  const canFiles = admin || inc.declarantId === currentUser.id;
  container.innerHTML = `
    <div class="card" style="border-top:4px solid var(--ac)">
      <h3>Détails de l'Incident Réseau : ${esc(inc.id)}</h3>
      <div class="f" style="margin-top:10px;">
        <div><span class="mut">Client :</span><br><b>${esc(inc.clientNom)}</b></div>
        <div><span class="mut">Déclaré par (Partenaire) :</span><br><b>${window.partnerLink(inc.declarantName, inc.declarantEmail)}</b></div>
        <div><span class="mut">Catégorie :</span><br><b>${esc(inc.cat)}</b></div>
        <div><span class="mut">Type précis :</span><br><b>${esc(inc.type)}</b></div>
        <div><span class="mut">Montant total :</span><br><b>${window.mad(inc.mTot)}</b></div>
        <div><span class="mut">Montant réglé :</span><br><b>${window.mad(inc.mPaye)}</b></div>
        <div><span class="mut">Montant restant :</span><br><b style="color:var(--ko)">${window.mad(inc.mRest)}</b></div>
        <div><span class="mut">Retard :</span><br><b style="color:var(--wa)">${esc(inc.retard)} jours</b></div>
        <div style="grid-column: 1 / -1;"><span class="mut">Description :</span><br><b class="wrap">${esc(inc.desc || 'Aucune description')}</b></div>
        <div style="grid-column: 1 / -1;">
          <span class="mut">Workflow :</span><br>
          ${canWf
            ? `<select class="wf-select" onchange="window.setWorkflow('${esc(inc.uid)}', this.value)">${window.WF.map(s => `<option${s.v === inc.workflow ? ' selected' : ''}>${s.v}</option>`).join('')}</select>`
            : window.wfBadge(inc.workflow)}
          ${canWf ? '' : (currentUser.role === 'AGENT'
            ? '<div class="note">Vous pourrez modifier le workflow dès que vous aurez assigné un dossier Juridique ou Recouvrement de ce client à une société (section « Juridique » / « Recouvrement »).</div>'
            : '<div class="note">Seuls un administrateur ou l’agent en charge du dossier peuvent modifier le workflow.</div>')}
        </div>
      </div>

      <h4 style="margin:16px 0 6px">Paiements enregistrés</h4>
      ${inc.payments.length ? `<div class="tw"><table><tr><th>Date</th><th>Montant</th><th>Enregistré par</th><th>Note</th></tr>
        ${inc.payments.map(p => `<tr><td>${esc(p.h)}</td><td><b>${window.mad(p.amount)}</b></td><td>${esc(p.u)}</td><td class="wrap">${esc(p.note)}</td></tr>`).join('')}</table></div>`
        : '<p class="mut">Aucun paiement enregistré.</p>'}
      ${admin && inc.mRest > 0 ? `
        <div class="f" style="margin-top:10px;align-items:end">
          <div><label>Montant reçu (MAD, max ${window.mad(inc.mRest)})</label><input id="pay-amt" type="number" min="0" step="0.01"></div>
          <div><label>Note (facultatif)</label><input id="pay-note" placeholder="Virement du 12/10, chèque n° …"></div>
          <div><label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="pay-reg" checked> Marquer « Régularisé » si soldé</label>
            <button onclick="window.recordPayment('${esc(inc.uid)}', this)">Enregistrer le paiement</button></div>
        </div>` : ''}

      ${window.declsHtml(inc)}

      <h4 style="margin:16px 0 6px">Pièces justificatives</h4>
      ${inc.files.length ? `<ul class="files">${inc.files.map(f => `<li>📎 <b>${esc(f.name)}</b>
        <span class="mut">${esc(window.fmtSize(f.size))} · ${esc(f.u)} · ${esc(f.h)}</span>
        <button class="sec sm" data-path="${esc(f.path)}" onclick="window.openFile(this.dataset.path)">Ouvrir</button>
        ${f.id && f.by && f.by === currentUser.id ? `<button class="ko sm" data-id="${esc(f.id)}" data-path="${esc(f.path)}" data-inc="${esc(inc.uid)}" onclick="window.removeFile(this)">Retirer</button>` : ''}</li>`).join('')}</ul>`
        : '<p class="mut">Aucune pièce jointe.</p>'}
      ${canFiles ? `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <input id="det-file" type="file" multiple accept="${window.FILE_ACCEPT}" style="max-width:360px">
          <button class="sec sm" onclick="window.addFilesToIncident('${esc(inc.uid)}', this)">Ajouter</button></div>`
        : '<p class="note">Seuls le déclarant et un administrateur peuvent ajouter des pièces.</p>'}
      ${isDeclarantPartner(inc) ? '<p class="note">Vous pouvez à tout moment ajouter des justificatifs de paiement (virement, chèque, reçu…) : l’équipe LiliaTrust est prévenue.</p>' : ''}

      <h4 style="margin:16px 0 6px">Historique du workflow</h4>
      <div class="tw"><table>
        <tr><th>Date</th><th>Utilisateur</th><th>Changement</th></tr>
        ${inc.hist.slice().reverse().map(x => `<tr><td>${esc(x.h)}</td><td>${esc(x.u)}</td><td>${x.from ? window.wfBadge(x.from) + ' → ' : ''}${window.wfBadge(x.to)}</td></tr>`).join('')}
      </table></div>
      <hr style="border:0; border-top:1px solid var(--line); margin:16px 0;">
      <button class="sec" onclick="window.renderIncList()">← Retour</button>
      ${window.isStaff() ? '<p class="note" style="margin-top:12px"><em>Pour prendre une action (dossier juridique ou recouvrement), veuillez vous rendre dans la section « Clients ».</em></p>' : ''}
    </div>`;
};

