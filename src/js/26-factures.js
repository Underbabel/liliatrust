// ---------- Factures ----------
window.invFor = sid => (B.invoices || []).find(i => i.statement_id === sid);
window.issueInvoice = async function(sid, btn) {
  const st = B.statements.find(s => s.id === sid);
  if (!st) return;
  let ice = prompt('ICE du client facturé (' + (st.partner_name || B.shown.partner_name) + ') — obligatoire sur une facture marocaine.\nLaissez vide pour émettre sans ICE.', '');
  if (ice === null) return;
  ice = ice.trim();
  if (ice && !/^\d{15}$/.test(ice.replace(/\s/g, ''))) { window.toast('Un ICE comporte 15 chiffres.'); return; }
  if (!confirm('Émettre la facture du relevé ' + st.number + ' ? Une facture émise ne peut plus être modifiée.')) return;
  if (btn) btn.disabled = true;
  const { error } = await window.supabaseClient.rpc('issue_invoice', { p_statement: sid, p_partner_ice: ice.replace(/\s/g, '') || null });
  if (btn) btn.disabled = false;
  if (error) { window.toast('Émission refusée : ' + error.message, 8000); return; }
  window.toast('Facture émise.');
  await window.openBilling(B.statementsFor);
};
window.exportInvoicePdf = async function(sid, btn) {
  const inv = window.invFor(sid);
  if (!inv) return;
  const old = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = 'PDF…'; }
  try {
    const s = inv.seller || {}, pm = window.pdfMad;
    const b = await window.pdfBuilder('Facture ' + inv.number, 'Date : ' + window.fmtDate(inv.issue_date));
    b.h2('Émetteur');
    b.kv([['Raison sociale', (s.legal_name || '') + (s.legal_form ? ' (' + s.legal_form + ')' : '')], ['Adresse', [s.address, s.city].filter(Boolean).join(', ')],
      ['ICE', s.ice], ['Identifiant fiscal (IF)', s.if_fiscal], ['Registre de commerce (RC)', s.rc], ['Patente', s.patente],
      ['Téléphone', s.phone], ['Email', s.email]]);
    b.space(2);
    b.h2('Client');
    b.kv([['Raison sociale', inv.partner_name], ['Adresse', inv.partner_address], ['ICE', inv.partner_ice], ['Email', inv.partner_email]]);
    b.space(2);
    b.h2('Facture');
    b.kv([['N° de facture', inv.number], ['Date d’émission', window.fmtDate(inv.issue_date)], ['Période facturée', window.monthLabel(inv.period_label + '-01')], ['Devise', 'Dirham marocain (MAD)']]);
    b.space(3);
    b.table(['Désignation', 'Qté', 'Montant HT (MAD)'],
      (inv.lines || []).map(l => [l.label, String(l.qty), window.fmtNum(l.amount)]), [112, 20, 50], ['l', 'r', 'r']);
    b.table(['', 'Montant (MAD)'], [
      ['Total HT', window.fmtNum(inv.amount_ht)],
      ['TVA ' + window.fmtNum(inv.vat_rate, 2).replace(/,00$/, '') + ' %', window.fmtNum(inv.vat_amount)],
      { bold: true, cells: ['Total TTC', window.fmtNum(inv.amount_ttc)] }], [132, 50], ['l', 'r']);
    b.space(2);
    b.text('Arrêtée la présente facture à la somme de : ' + window.nombreEnLettres(inv.amount_ttc) + ' toutes taxes comprises.', { bold: true });
    b.space(2);
    if (inv.payment_terms) b.text('Conditions de paiement : ' + inv.payment_terms);
    if (s.rib) b.text('RIB : ' + s.rib);
    b.space(4);
    b.text([s.legal_name, s.legal_form, s.address && (s.address + (s.city ? ', ' + s.city : '')), s.ice && 'ICE ' + s.ice, s.rc && 'RC ' + s.rc, s.if_fiscal && 'IF ' + s.if_fiscal, s.patente && 'Patente ' + s.patente].filter(Boolean).join(' - '),
      { size: 8, color: [93, 107, 120] });
    b.finish(inv.number + '-' + window.fileSafe(inv.partner_name) + '.pdf');
  } catch (e) { window.pdfFailed(e); }
  finally { if (btn) { btn.disabled = false; btn.textContent = old; } }
};

// ======================================================================================
// v9 : doublons, recherche avancée + export Excel, délai de traitement (SLA), réattribution
// ======================================================================================

