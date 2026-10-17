// ---------- Rapports ----------
window.RP = { data: null, partner: null, month: null };
window.curMonth = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
window.reportPartners = () => D.users.filter(u => u.role === 'PARTNER');
window.reportView = function() {
  const staff = window.isStaff(), parts = window.reportPartners();
  const cur = window.RP.month || window.curMonth();
  const sel = window.RP.partner || (staff ? (parts[0] && parts[0].id) : window.currentUser.id);
  return `<h2>Rapports</h2>
  <div class="card">
    <h3>Bilan mensuel d’un partenaire</h3>
    <p class="note">Incidents déclarés, montants récupérés et vérifications effectuées sur le mois, avec l’état du portefeuille. ${staff ? 'Choisissez un partenaire et un mois.' : ''}</p>
    <div class="f" style="align-items:end">
      ${staff ? `<div><label>Partenaire</label><select id="rp-partner">${parts.map(p => `<option value="${esc(p.id)}"${p.id === sel ? ' selected' : ''}>${esc(p.name)}${p.active ? '' : ' (désactivé)'}</option>`).join('') || '<option value="">Aucun partenaire</option>'}</select></div>` : ''}
      <div><label>Mois</label><input id="rp-month" type="month" value="${esc(cur)}" max="${esc(window.curMonth())}"></div>
      <div><button onclick="window.loadReport(this)">Afficher</button> <button class="sec" onclick="window.exportReportPdf(this)">📄 Télécharger en PDF</button></div>
    </div>
  </div>
  <div id="rp-box"><p class="mut">Choisissez un mois puis « Afficher ».</p></div>`;
};
window.loadReport = async function(btn) {
  const staff = window.isStaff();
  const pid = staff ? ($('rp-partner') ? $('rp-partner').value : '') : window.currentUser.id;
  const m = $('rp-month') ? $('rp-month').value : '';
  if (!pid) { window.toast('Aucun partenaire sélectionné.'); return null; }
  if (!/^\d{4}-\d{2}$/.test(m)) { window.toast('Choisissez un mois.'); return null; }
  if (btn) btn.disabled = true;
  const { data, error } = await window.supabaseClient.rpc('partner_report', { p_partner: pid, p_month: m + '-01' });
  if (btn) btn.disabled = false;
  if (error) { window.toast('Rapport indisponible : ' + error.message, 7000); return null; }
  window.RP = { data, partner: pid, month: m };
  window.renderReport();
  window.log('Consultation du rapport mensuel ' + m + ' de ' + data.partner.name);
  return data;
};
window.renderReport = function() {
  const box = $('rp-box'), d = window.RP.data;
  if (!box || !d) return;
  const sumT = d.declared.reduce((a, i) => a + Number(i.m_tot || 0), 0);
  const rec = d.recovered.reduce((a, i) => a + Number(i.amount || 0), 0);
  const lbl = window.monthLabel(d.month + '-01');
  box.innerHTML = `
    <div class="grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:12px">
      <div class="card grad-1"><div class="mut">Incidents déclarés</div><div class="kpi">${d.declared.length}</div><small class="mut">${window.mad(sumT)}</small></div>
      <div class="card grad-3"><div class="mut">Montants récupérés</div><div class="kpi">${window.mad(rec)}</div><small class="mut">${d.recovered.length} paiement(s)</small></div>
      <div class="card grad-2"><div class="mut">Vérifications</div><div class="kpi">${Number(d.verifications.cheque) + Number(d.verifications.kyc)}</div><small class="mut">${d.verifications.cheque} chèque(s) · ${d.verifications.kyc} KYC</small></div>
      <div class="card grad-5"><div class="mut">Portefeuille ouvert</div><div class="kpi">${d.portfolio.open_count}</div><small class="mut">${window.mad(d.portfolio.open_rest)} restant</small></div>
    </div>
    <div class="card tw"><h3>Incidents déclarés en ${esc(lbl)}</h3>
      <table><tr><th>N°</th><th>Client</th><th>Type</th><th style="text-align:right">Montant</th><th>Workflow</th></tr>
      ${d.declared.map(i => `<tr><td>${esc(i.ref)}</td><td>${esc(i.client)}</td><td>${esc(i.type)}</td><td style="text-align:right">${window.mad(i.m_tot)}</td><td>${window.wfBadge(i.workflow)}</td></tr>`).join('') || '<tr><td colspan="5" class="mut">Aucun incident déclaré ce mois-ci.</td></tr>'}</table></div>
    <div class="card tw"><h3>Montants récupérés</h3>
      <table><tr><th>Date</th><th>Incident</th><th>Client</th><th style="text-align:right">Montant</th></tr>
      ${d.recovered.map(r => `<tr><td>${esc(window.fmtDate(r.at))}</td><td>${esc(r.ref)}</td><td>${esc(r.client)}</td><td style="text-align:right">${window.mad(r.amount)}</td></tr>`).join('') || '<tr><td colspan="4" class="mut">Aucun paiement enregistré ce mois-ci.</td></tr>'}</table></div>
    <div class="card tw"><h3>Dossiers juridique et recouvrement</h3>
      <table><tr><th>N°</th><th>Type</th><th>Client</th><th>Statut</th></tr>
      ${d.tickets.map(t => `<tr><td>${esc(t.n)}</td><td>${esc(t.kind)}</td><td>${esc(t.client)}</td><td><span class="badge o">${esc(t.status)}</span></td></tr>`).join('') || '<tr><td colspan="4" class="mut">Aucun dossier.</td></tr>'}</table></div>`;
};
window.exportReportPdf = async function(btn) {
  const d = (window.RP.data && window.RP.partner === (window.isStaff() ? ($('rp-partner') && $('rp-partner').value) : window.currentUser.id) && window.RP.month === ($('rp-month') && $('rp-month').value))
    ? window.RP.data : await window.loadReport(null);
  if (!d) return;
  const old = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = 'PDF…'; }
  try {
    const lbl = window.monthLabel(d.month + '-01'), L = lbl.charAt(0).toUpperCase() + lbl.slice(1);
    const b = await window.pdfBuilder('Bilan mensuel', L);
    b.h2('Partenaire');
    b.kv([['Nom', d.partner.name], ['Secteur', d.partner.industry], ['Email', d.partner.email], ['Téléphone', d.partner.phone], ['Adresse', d.partner.adresse], ['Période', L]]);
    b.space(3);
    const sumT = d.declared.reduce((a, i) => a + Number(i.m_tot || 0), 0), rec = d.recovered.reduce((a, i) => a + Number(i.amount || 0), 0);
    b.h2('Synthèse du mois');
    b.kv([['Incidents déclarés', String(d.declared.length)], ['Montant déclaré', window.pdfMad(sumT)],
      ['Montants récupérés', window.pdfMad(rec)], ['Paiements enregistrés', String(d.recovered.length)],
      ['Vérifications chèque', String(d.verifications.cheque)], ['Vérifications KYC', String(d.verifications.kyc)],
      ['Incidents encore ouverts (total)', String(d.portfolio.open_count)], ['Montant restant dû (total)', window.pdfMad(d.portfolio.open_rest)]]);
    b.space(3);
    b.h2('Incidents déclarés');
    if (d.declared.length) b.table(['N°', 'Client', 'Type', 'Montant (MAD)', 'Workflow'],
      [...d.declared.map(i => [i.ref, i.client, i.type, window.fmtNum(i.m_tot), i.workflow]), { bold: true, cells: ['TOTAL', '', '', window.fmtNum(sumT), ''] }],
      [28, 56, 36, 30, 32], ['l', 'l', 'l', 'r', 'l']);
    else b.text('Aucun incident déclaré ce mois-ci.', { italic: true });
    b.h2('Montants récupérés');
    if (d.recovered.length) b.table(['Date', 'Incident', 'Client', 'Montant (MAD)'],
      [...d.recovered.map(r => [window.fmtDate(r.at), r.ref, r.client, window.fmtNum(r.amount)]), { bold: true, cells: ['TOTAL', '', '', window.fmtNum(rec)] }],
      [30, 36, 78, 38], ['l', 'l', 'l', 'r']);
    else b.text('Aucun paiement enregistré ce mois-ci.', { italic: true });
    b.h2('Répartition du portefeuille par workflow');
    const wf = Object.entries(d.portfolio.by_workflow || {});
    if (wf.length) b.table(['Workflow', 'Incidents'], wf.map(([k, v]) => [k, String(v)]), [140, 42], ['l', 'r']);
    else b.text('Aucun incident.', { italic: true });
    b.h2('Dossiers juridique et recouvrement');
    if (d.tickets.length) b.table(['N°', 'Type', 'Client', 'Statut'], d.tickets.map(t => [t.n, t.kind, t.client, t.status]), [34, 34, 70, 44]);
    else b.text('Aucun dossier.', { italic: true });
    b.finish('Bilan-' + d.month + '-' + window.fileSafe(d.partner.name) + '.pdf');
    window.log('Export PDF du bilan ' + d.month + ' de ' + d.partner.name);
  } catch (e) { window.pdfFailed(e); }
  finally { if (btn) { btn.disabled = false; btn.textContent = old; } }
};

