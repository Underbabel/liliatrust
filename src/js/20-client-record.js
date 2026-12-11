// ---------- client record ----------
// A declarant whose account has the PARTNER role gets a green tick (distinguishes network partners from internal users)
window.ticketStatusOf = (clientId, kind) => D.ticketStatus.find(t => t.client_id === clientId && t.kind === kind) || null;
window.ticketBadge = (clientId, kind) => { const t = window.ticketStatusOf(clientId, kind); return t ? `<span class="badge o" title="${esc(t.n)}">${esc(t.status)}</span>` : '<span class="mut">Aucun</span>'; };
window.isPartnerDeclarant = inc => {
  const u = D.users.find(x => (inc.declarantId && x.id === inc.declarantId) || (inc.declarantEmail && x.email === inc.declarantEmail));
  return !!u && u.role === 'PARTNER';
};
// ADMIN / AGENT: every client. PARTNER: only the clients where he declared at least one incident (also enforced by RLS)
window.canOpenTicketsOn = c => window.isAdmin() || (!!window.currentUser && window.currentUser.role === 'PARTNER' && c.inc.some(i => i.declarantId === window.currentUser.id));
window.setPartnerOnly = function(on) {
  window._partnerOnly = !!on;
  const fid = ($('fi') && $('fi').innerHTML.trim()) ? window._ficheId : null;
  window.go('clients', window._clientQ);
  if (fid && D.clients.some(x => x.id === fid)) window.fiche(fid, true);
};
// open the client record from anywhere (e.g. from the incidents table)
window.openClientFiche = function(id) {
  const c = D.clients.find(x => x.id == id);
  if (!c) { window.toast('Fiche client introuvable.'); return; }
  window.go('clients', c.nom);
  window.fiche(id);
};
window.fiche = function(id, noScroll){
  window._ficheId = id;
  const c = D.clients.find(x => x.id == id);
  const fi = $('fi');
  if (!fi || !c) return;
  const shownInc = window._partnerOnly ? c.inc.filter(window.isPartnerDeclarant) : c.inc;
  const jurCase = D.cases.find(x => x.k === 'Juridique' && x.clientId === c.id);
  const recCase = D.cases.find(x => x.k === 'Recouvrement' && x.clientId === c.id);
  const caseBlock = (label, cs) => `<div>
      <span class="mut">${label} :</span><br>
      ${cs ? `<a href="javascript:void(0)" class="lnk" data-id="${esc(cs.id)}" onclick="window.viewCase(this.dataset.id)"><b>${esc(cs.n)}</b></a>` : '<b>Aucun</b>'}<br>
      ${cs ? `<span class="badge o">Statut : ${esc(cs.s)}</span><br><small class="mut">Initié par : ${esc(cs.initiator)}</small>
        <br><small class="mut">${cs.firm ? esc(window.CASE_LABEL[cs.k].Firm) + ' : <b>' + esc(cs.firm.name) + '</b>' : '<em>Non assigné(e) à une société</em>'}</small>${window.byAgent(cs) ? `<br><span class="agent-tag">👤 Agent : ${esc(cs.assignedByName)}</span>` : ''}` : ''}
    </div>`;

  fi.innerHTML = `
    <div class="sec">
      <div class="sec-head sh-1">Fiche Holistique Réseau : ${esc(c.nom)}${c.anonymizedAt ? ' <span class="badge n">Anonymisé</span>' : ''}</div>
      <div class="sec-body tint-1">
        <div class="f">
          <div><span class="mut">Type :</span><br><b>${esc(c.typeEnt)}</b></div>
          <div><span class="mut">RC/CNE :</span><br><b>${esc(c.rcCne)}</b></div>
          <div><span class="mut">ICE :</span><br><b>${esc(c.ice || 'N/A')}</b></div>
          <div><span class="mut">Téléphone :</span><br><b>${esc(c.phone1 || 'N/A')}</b></div>
          <div style="grid-column: 1 / -1;"><span class="mut">Adresse :</span><br><b>${esc(c.adresse || 'N/A')}</b></div>
        </div>
      </div>
    </div>

    ${c.typeEnt === 'entreprise' && !c.anonymizedAt ? '<div id="kyc-fiche"></div>' : ''}

    ${window.isStaff() ? `<div class="sec">
      <div class="sec-head sh-2">Workflows Actifs & Suivi des Tickets</div>
      <div class="sec-body tint-2">
        <div class="f">${caseBlock('Ticket Juridique', jurCase)}${caseBlock('Ticket Recouvrement', recCase)}</div>
      </div>
    </div>` : `<div class="sec">
      <div class="sec-head sh-2">Suivi des Tickets Juridique & Recouvrement</div>
      <div class="sec-body tint-2">
        <div class="f">${['Juridique', 'Recouvrement'].map(k => { const t = window.ticketStatusOf(c.id, k);
          return `<div><span class="mut">Ticket ${k} :</span><br>${t ? `<b>${esc(t.n)}</b><br><span class="badge o">Statut : ${esc(t.status)}</span>` : '<b>Aucun</b>'}</div>`; }).join('')}</div>
        <p class="note">Suivi en lecture seule : les dossiers sont pris en charge par l’équipe LiliaTrust (administrateurs et agents).</p>
      </div>
    </div>`}

    <div class="sec">
      <div class="sec-head sh-3">Incidents Déclarés par le Réseau (${shownInc.length}${shownInc.length !== c.inc.length ? ' / ' + c.inc.length : ''})</div>
      <div class="sec-body tint-3">
        ${shownInc.length > 0 ? `
          <p class="note" style="margin:0 0 8px">${window._partnerOnly ? 'Filtre « partenaires » actif : ' + shownInc.length + ' incident(s) sur ' + c.inc.length + '.' : c.inc.filter(window.isPartnerDeclarant).length + ' incident(s) sur ' + c.inc.length + ' déclaré(s) par un partenaire (interrupteur en haut de la page).'}</p>
          <div class="tw"><table>
            <tr><th>N° Incident</th><th>Type</th><th>Montant Restant</th><th>Date</th><th>Déclarant (Partenaire)</th><th>Workflow</th></tr>
            ${shownInc.map(inc => `
              <tr>
                <td><a href="javascript:void(0)" class="inc-ref" style="text-decoration:none" data-id="${esc(inc.uid)}" title="Ouvrir l’incident" onclick="window.openIncident(this.dataset.id)">${esc(inc.id)}</a></td>
                <td><b>${esc(inc.type)}</b>${inc.origin === 'verification' ? ' <span class="badge o" title="Généré automatiquement suite à un échec de vérification">Auto</span>' : ''}</td>
                <td>${window.mad(inc.mRest)}</td>
                <td>${esc(inc.d)}</td>
                <td>${window.partnerLink(inc.declarantName, inc.declarantEmail)}</td>
                <td>${window.wfBadge(inc.workflow)}</td>
              </tr>
            `).join('')}
          </table></div>
        ` : `<p class="mut">${window._partnerOnly && c.inc.length ? 'Aucun incident déclaré par un partenaire sur cette entité.' : 'Aucun incident enregistré sur cette entité.'}</p>`}
      </div>
    </div>

    <div class="card">
      ${window.canOpenTicketsOn(c) ? `<button onclick="window.mk('Juridique','${esc(c.id)}')">Ouvrir / Gérer Juridique</button>
      <button onclick="window.mk('Recouvrement','${esc(c.id)}')">Ouvrir / Gérer Recouvrement</button>`
        : window.isStaff() ? ((jurCase ? `<button onclick="window.mk('Juridique','${esc(c.id)}')">Gérer Juridique</button> ` : '') + (recCase ? `<button onclick="window.mk('Recouvrement','${esc(c.id)}')">Gérer Recouvrement</button>` : '') || '<p class="mut" style="margin:0"><em>Aucun ticket ouvert. Les tickets sont ouverts par les partenaires et les administrateurs ; les agents les traitent.</em></p>')
        : '<p class="mut" style="margin:0"><em>Vous pouvez ouvrir un ticket Juridique ou Recouvrement uniquement pour un client sur lequel vous avez déclaré un incident.</em></p>'}
    </div>
    ${window.isAdmin() ? `<div class="card">
      <h3>Données personnelles (loi 09-08)</h3>
      <p class="note">Droit à l’effacement ou à l’anonymisation de cette entité. Opérations irréversibles, enregistrées dans le journal d’audit.</p>
      <button class="sec" ${c.anonymizedAt ? 'disabled' : ''} onclick="window.anonymizeClient('${esc(c.id)}', this)">Anonymiser</button>
      <button class="ko" onclick="window.eraseClient('${esc(c.id)}', this)">Effacer définitivement</button>
    </div>` : ''}`;
  if (c.typeEnt === 'entreprise' && !c.anonymizedAt) window.loadKycFiche(c.id);
  if (!noScroll) fi.scrollIntoView();
};

// ======================================================================================
// v9 : conformité (loi 09-08), journal d'audit filtrable, exports Excel
// ======================================================================================
window.SHEETJS_URL = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
window.loadXlsx = function() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  if (window._xlsxP) return window._xlsxP;
  window._xlsxP = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = window.SHEETJS_URL; s.async = true;
    s.onload = () => window.XLSX ? resolve(window.XLSX) : reject(new Error('Module Excel introuvable'));
    s.onerror = () => { window._xlsxP = null; reject(new Error('Chargement du module Excel impossible')); };
    document.head.appendChild(s);
  });
  return window._xlsxP;
};
window.downloadBlob = function(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
};
// Excel (.xlsx) when the module can be loaded, otherwise a CSV file that Excel opens as well
window.exportRows = async function(filename, sheet, head, rows) {
  try {
    const X = await window.loadXlsx();
    const ws = X.utils.aoa_to_sheet([head, ...rows]);
    ws['!cols'] = head.map((h, i) => ({ wch: Math.min(60, Math.max(String(h).length + 2, ...rows.slice(0, 200).map(r => String(r[i] == null ? '' : r[i]).length + 2))) }));
    const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, String(sheet).slice(0, 31));
    X.writeFile(wb, filename + '.xlsx');
    return 'xlsx';
  } catch (e) {
    console.warn('Excel export unavailable, CSV fallback:', e);
    const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const csv = '﻿' + [head, ...rows].map(r => r.map(q).join(';')).join('\r\n');
    window.downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), filename + '.csv');
    window.toast('Module Excel indisponible : un fichier CSV (ouvrable dans Excel) a été téléchargé.', 5000);
    return 'csv';
  }
};
window.todayStamp = () => new Date().toISOString().slice(0, 10);

