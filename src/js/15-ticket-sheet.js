// ---------- ticket sheet (popup + PDF) ----------
window.openIncident = function(uid) { window.go('inc'); window.viewIncidentDetail(uid); };
window.fmtDate = v => {
  if (!v) return 'N/A';
  try {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v));
    return (m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(v)).toLocaleDateString('fr-FR');
  } catch (e) { return String(v); }
};

window.incidentBlockHtml = inc => `
  <div class="inc-box">
    <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center">
      <b>${esc(inc.id)} · ${esc(inc.type)}</b>${window.wfBadge(inc.workflow)}
    </div>
    <div class="mut">${esc(inc.cat)}</div>
    <div class="f" style="margin-top:8px">
      <div><span class="mut">Montant total</span><br><b>${window.mad(inc.mTot)}</b></div>
      <div><span class="mut">Réglé</span><br><b>${window.mad(inc.mPaye)}</b></div>
      <div><span class="mut">Restant</span><br><b style="color:var(--ko)">${window.mad(inc.mRest)}</b></div>
      <div><span class="mut">Retard</span><br><b>${esc(inc.retard)} jour(s)</b></div>
      <div><span class="mut">Date de l’incident</span><br><b>${esc(window.fmtDate(inc.d))}</b></div>
      <div><span class="mut">N° pièce</span><br><b>${esc(inc.ref)}</b></div>
      <div><span class="mut">Déclarant</span><br><b>${esc(inc.declarantName || 'N/A')}</b></div>
      <div><span class="mut">Pièces jointes</span><br><b>${inc.files.length ? inc.files.map(f => esc(f.name)).join(', ') : 'Aucune'}</b></div>
    </div>
    <div class="wrap" style="margin-top:6px"><span class="mut">Description :</span> ${esc(inc.desc || 'Aucune description')}</div>
  </div>`;

window.viewCase = function(id) {
  const c = D.cases.find(x => x.id === id);
  if (!c) return;
  const cl = D.clients.find(x => x.id === c.clientId);
  const incs = cl ? cl.inc : [];
  const L = window.CASE_LABEL[c.k];
  const f = c.firm;
  const totRest = incs.reduce((a, i) => a + (i.mRest || 0), 0);
  window.openModal('Dossier ' + c.n + ' · ' + L.title, `
    <div class="f">
      <div><span class="mut">Statut</span><br><span class="badge o">${esc(c.s)}</span></div>
      <div><span class="mut">Montant du dossier (à l’ouverture)</span><br><b>${window.mad(c.m)}</b></div>
      <div><span class="mut">Restant dû aujourd’hui</span><br><b style="color:var(--ko)">${window.mad(totRest)}</b></div>
      <div><span class="mut">Initié par</span><br><b>${esc(c.initiator)}</b></div>
      <div><span class="mut">Ouvert le</span><br><b>${esc(window.fmtDate(c.createdAt))}</b></div>
      <div><span class="mut">Urgence</span><br>${window.isStaff()
        ? `<select onchange="window.setCaseUrgency('${esc(c.id)}', this.value, 'modal')"><option value="Normale"${c.urgency === 'Normale' ? ' selected' : ''}>Normale</option><option value="Urgente"${c.urgency === 'Urgente' ? ' selected' : ''}>Urgente</option></select>`
        : `<b>${esc(c.urgency)}</b>`}</div>
      <div><span class="mut">Délai de prise en charge</span><br><b>${esc(c.slaHours)} h</b> ${c.firstAssignedAt
        ? `<small class="mut">· pris en charge après ${window.fmtHours((new Date(c.firstAssignedAt) - new Date(c.createdAt)) / 3600000)}</small>`
        : (window.slaOverdue(c) ? '<span class="badge r">Dépassé</span>' : window.slaReminder(c) ? '<span class="badge o">Bientôt atteint</span>' : '')}</div>
      <div><span class="mut">Responsable</span><br><b>${esc(c.ownerName || 'Non attribué')}</b></div>
    </div>
    <div class="sec-head sh-1" style="margin-top:14px">Client</div>
    ${cl ? `<div class="f">
      <div><span class="mut">Nom / Raison sociale</span><br><b>${esc(cl.nom)}</b></div>
      <div><span class="mut">Type</span><br><b>${esc(cl.typeEnt)}</b></div>
      <div><span class="mut">RC / CNE</span><br><b>${esc(cl.rcCne)}</b></div>
      <div><span class="mut">ICE</span><br><b>${esc(cl.ice || 'N/A')}</b></div>
      <div><span class="mut">Téléphone</span><br><b>${esc(cl.phone1 || 'N/A')}</b></div>
      <div><span class="mut">Email</span><br><b>${esc(cl.email || 'N/A')}</b></div>
      <div style="grid-column:1 / -1"><span class="mut">Adresse</span><br><b>${esc(cl.adresse || 'N/A')}</b></div></div>` : '<p class="mut">Client introuvable.</p>'}
    <div class="sec-head sh-2" style="margin-top:14px">${esc(L.Firm)} assigné(e)</div>
    ${f ? `<div class="f">
      <div><span class="mut">Nom</span><br><b>${esc(f.name)}</b></div>
      <div><span class="mut">Téléphone(s)</span><br><b>${esc([f.phone1, f.phone2].filter(Boolean).join(' / ') || 'N/A')}</b></div>
      <div><span class="mut">Email</span><br><b>${esc(f.email || 'N/A')}</b></div>
      <div><span class="mut">Adresse</span><br><b>${esc(f.adresse || 'N/A')}</b></div>
      <div><span class="mut">Assigné par</span><br><b>${esc(c.assignedByName || 'N/A')}</b></div></div>`
      : '<p class="mut"><em>Dossier non encore assigné à une société.</em></p>'}
    <div class="sec-head sh-3" style="margin-top:14px">Incidents du client (${incs.length})</div>
    ${incs.map(window.incidentBlockHtml).join('') || '<p class="mut">Aucun incident enregistré.</p>'}
    <div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap">
      <button data-id="${esc(c.id)}" onclick="window.exportCasePdf(this.dataset.id, this)">📄 Exporter en PDF</button>
    </div>`, true);
};

window.exportCasePdf = async function(id, btn) {
  const c = D.cases.find(x => x.id === id);
  if (!c) return;
  const cl = D.clients.find(x => x.id === c.clientId);
  const incs = cl ? cl.inc : [];
  const L = window.CASE_LABEL[c.k];
  if (btn) { btn.disabled = true; btn.textContent = 'Génération du PDF…'; }
  try {
    const b = await window.pdfBuilder('Dossier ' + c.n + ' - ' + L.title, 'Édité le ' + new Date().toLocaleDateString('fr-FR'));
    b.h2('Dossier');
    b.kv([['N° dossier', c.n], ['Type', L.title], ['Statut', c.s], ['Montant à l\'ouverture', window.pdfMad(c.m)],
      ['Restant dû aujourd\'hui', window.pdfMad(incs.reduce((a, i) => a + (i.mRest || 0), 0))], ['Initié par', c.initiator],
      ['Ouvert le', window.fmtDate(c.createdAt)], ['Urgence', c.urgency], ['Délai de prise en charge', c.slaHours + ' h'], ['Responsable', c.ownerName || 'Non attribué']]);
    b.space(3);
    b.h2('Client');
    if (cl) b.kv([['Nom / Raison sociale', cl.nom], ['Type', cl.typeEnt], ['RC / CNE', cl.rcCne], ['ICE', cl.ice || 'N/A'],
      ['IF', cl.ifFiscal || 'N/A'], ['Téléphone', cl.phone1 || 'N/A'], ['Email', cl.email || 'N/A'], ['Adresse', cl.adresse || 'N/A']]);
    b.space(3);
    b.h2(L.Firm + ' assigné(e)');
    if (c.firm) b.kv([['Nom', c.firm.name], ['Téléphone(s)', [c.firm.phone1, c.firm.phone2].filter(Boolean).join(' / ') || 'N/A'],
      ['Email', c.firm.email || 'N/A'], ['Adresse', c.firm.adresse || 'N/A'], ['Assigné par', c.assignedByName || 'N/A']]);
    else b.text('Dossier non encore assigné à une société.', { italic: true });
    b.space(3);
    b.h2('Incidents du client (' + incs.length + ')');
    if (incs.length) {
      b.table(['Réf', 'Type', 'Total', 'Réglé', 'Restant', 'Retard', 'Workflow'],
        [...incs.map(i => [i.id, i.type, window.fmtNum(i.mTot), window.fmtNum(i.mPaye), window.fmtNum(i.mRest), i.retard + ' j', i.workflow]),
         { bold: true, cells: ['TOTAL', '', window.fmtNum(incs.reduce((a, i) => a + i.mTot, 0)), window.fmtNum(incs.reduce((a, i) => a + i.mPaye, 0)),
           window.fmtNum(incs.reduce((a, i) => a + i.mRest, 0)), '', ''] }],
        [27, 56, 24, 24, 24, 12, 15], ['l', 'l', 'r', 'r', 'r', 'r', 'l']);
      incs.forEach(i => {
        b.need(26);
        b.text(i.id + ' - ' + i.type + ' (' + i.cat + ')', { bold: true });
        b.text('Date : ' + window.fmtDate(i.d) + ' | N° pièce : ' + i.ref + ' | Déclarant : ' + (i.declarantName || 'N/A'), { indent: 2, size: 8.5 });
        b.text('Description : ' + (i.desc || 'Aucune description'), { indent: 2, size: 8.5 });
        b.text('Pièces jointes : ' + (i.files.length ? i.files.map(f => f.name).join(', ') : 'Aucune'), { indent: 2, size: 8.5 });
        b.space(2);
      });
    } else b.text('Aucun incident enregistré.', { italic: true });
    b.finish('Dossier-' + window.fileSafe(c.n) + '.pdf');
    window.log('Export PDF du dossier ' + c.n);
  } catch (e) { window.pdfFailed(e); }
  finally { if (btn) { btn.disabled = false; btn.textContent = '📄 Exporter en PDF'; } }
};

