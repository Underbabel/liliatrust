// ---------- billing (ADMIN: all partners, PARTNER: himself, AGENT: never) ----------
window.B = { preview: null, overview: null, err: '', partnerId: null, statements: [], rates: null, invoices: [] };
window.canSeeBilling = () => !!window.currentUser && (window.isAdmin() || window.currentUser.role === 'PARTNER');
window.windowLabel = (a, b) => (a && b) ? 'du ' + window.fmtDate(a) + ' au ' + window.fmtDate(new Date(new Date(b).getTime() - 1)) : '';
window.monthLabel = p => { try { return new Date(String(p).slice(0, 10) + 'T12:00:00').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }); } catch (e) { return String(p); } };

window.billingCardHtml = function() {
  if (!window.canSeeBilling()) return '';
  const admin = window.isAdmin();
  let kpi = '…';
  if (B.err) kpi = '—';
  else if (admin && B.overview) kpi = window.mad(B.overview.reduce((a, x) => a + Number(x.payable || 0), 0));
  else if (!admin && B.preview) kpi = window.mad(B.preview.payable);
  return `<div class="card grad-5 clickable" role="button" tabindex="0" title="${esc(B.err || 'Cliquez pour le détail de la facturation')}" onclick="window.openBilling()" onkeydown="if(event.key==='Enter')window.openBilling()">
      <div class="mut">💳 Facturation</div>
      <div class="kpi" style="font-size:1.3rem">${esc(kpi)}</div></div>`;
};
window.renderBillingCard = function() { const e = $('bill-slot'); if (e) e.innerHTML = window.billingCardHtml(); };

window.loadBilling = async function() {
  if (!window.canSeeBilling() || !window.supabaseClient) return;
  const c = window.supabaseClient;
  try {
    if (window.isAdmin()) {
      await c.rpc('generate_monthly_statements');             // creates the statements of finished months (idempotent)
      const r = await c.rpc('billing_overview');
      if (r.error) throw r.error;
      B.overview = r.data || [];
    } else {
      await c.rpc('ensure_my_statements');
      const r = await c.rpc('billing_preview');
      if (r.error) throw r.error;
      B.preview = r.data;
    }
    B.err = '';
  } catch (e) {
    console.warn('Billing unavailable:', e);
    B.err = 'Facturation indisponible : exécutez la dernière version du script SQL.';
  }
  window.renderBillingCard();
  window.renderGreeting();
};

// Add-ons are fixed amounts since v10; statements frozen earlier keep their percentage wording
window.addonDetail = (a, kind) => {
  const what = kind === 'juridique' ? 'juridique' : 'de recouvrement';
  if (a.fee == null && a.rate != null)
    return window.fmtPct(a.rate) + ' de ' + window.fmtAmt(a.base) + ' MAD (' + a.count + ' incident(s) liés à un dossier ' + what + ' ouvert)';
  return a.count + ' × ' + window.fmtAmt(a.fee) + ' MAD (' + a.count + ' incident(s) liés à un dossier ' + what + ' ouvert)';
};
window.billingLines = d => {
  const r = d.rates || {};
  const s = d.subscription, ch = d.cheque, ky = d.kyc, aj = d.addon_jur, ar = d.addon_rec;
  const partial = s.days < s.days_in_month;
  return [
    { label: 'Abonnement mensuel', detail: window.fmtAmt(s.fee) + ' MAD / mois' + (partial ? ' · ' + s.days + ' jour(s) sur ' + s.days_in_month + ' (prorata)' : ''), amount: s.amount },
    { label: 'Vérifications chèque', detail: ch.count + ' × ' + window.fmtAmt(ch.unit) + ' MAD', amount: ch.amount },
    { label: 'Vérifications KYC', detail: ky.count + ' × ' + window.fmtAmt(ky.unit) + ' MAD', amount: ky.amount },
    { label: 'Add-on Assistance juridique', detail: window.addonDetail(aj, 'juridique'), amount: aj.amount, items: aj.items },
    { label: 'Add-on Recouvrement', detail: window.addonDetail(ar, 'recouvrement'), amount: ar.amount, items: ar.items }
  ];
};

window.billingTableHtml = (d, totalLabel) => {
  const lines = window.billingLines(d);
  return `<div class="tw"><table>
    <tr><th>Désignation</th><th>Détail</th><th style="text-align:right">Montant</th></tr>
    ${lines.map(l => `<tr><td><b>${esc(l.label)}</b></td><td class="wrap">${esc(l.detail)}</td><td style="text-align:right"><b>${window.mad(l.amount)}</b></td></tr>
      ${(l.items && l.items.length) ? `<tr><td colspan="3" class="wrap"><details><summary class="mut">Voir les ${l.items.length} incident(s) concerné(s)</summary>
        <table>${l.items.map(i => `<tr><td>${esc(i.ref)}</td><td>${esc(i.client)}</td><td>${esc(i.ticket)}</td><td style="text-align:right">${window.mad(i.base)}</td><td style="text-align:right">${window.mad(i.amount)}</td></tr>`).join('')}</table></details></td></tr>` : ''}`).join('')}
    <tr><td colspan="2"><b>${esc(totalLabel)}</b></td><td style="text-align:right"><b style="font-size:1.1rem">${window.mad(d.total)}</b></td></tr>
  </table></div>`;
};

window.openBilling = async function(partnerId) {
  if (!window.canSeeBilling()) { window.toast('Section non disponible pour votre profil.'); return; }
  const c = window.supabaseClient, admin = window.isAdmin();
  window.openModal('💳 Facturation', '<p class="mut">Chargement…</p>', true);
  try {
    let target = window.currentUser.id;
    if (admin) {
      if (!B.overview) { const o = await c.rpc('billing_overview'); if (o.error) throw o.error; B.overview = o.data || []; }
      target = partnerId || B.partnerId || (B.overview[0] && B.overview[0].partner_id) || null;
      B.partnerId = target;
    }
    const rt = admin ? await c.from('billing_rates').select('*').order('effective_from', { ascending: false }).order('id', { ascending: false }).limit(1) : { data: [] };
    B.rates = (rt.data && rt.data[0]) || null;
    if (!target) {
      B.statements = []; B.preview = null;
      $('modal-body').innerHTML = window.billingBodyHtml(null);
      return;
    }
    const [pv, st, iv] = await Promise.all([
      c.rpc('billing_preview', admin ? { p_partner: target } : {}),
      c.from('billing_statements').select('*').eq('partner_id', target).order('period', { ascending: false }).limit(36),
      c.from('invoices').select('*').eq('partner_id', target).order('created_at', { ascending: false }).limit(60)
    ]);
    if (pv.error) throw pv.error;
    if (st.error) throw st.error;
    B.invoices = iv.error ? [] : (iv.data || []);
    B.statementsFor = target;
    B.statements = st.data || [];
    if (!admin) B.preview = pv.data;
    B.shown = pv.data;
    $('modal-body').innerHTML = window.billingBodyHtml(pv.data);
  } catch (e) {
    console.warn('Billing popup failed:', e);
    $('modal-body').innerHTML = `<p class="mut">Facturation indisponible : ${esc(e.message || e)}</p>`;
  }
};

window.billingBodyHtml = function(pv) {
  const admin = window.isAdmin();
  const picker = admin ? `<div class="f" style="margin-bottom:12px;align-items:end">
      <div><label>Partenaire</label><select id="bill-partner" onchange="window.openBilling(this.value)">
        ${(B.overview || []).map(o => `<option value="${esc(o.partner_id)}"${o.partner_id === B.partnerId ? ' selected' : ''}>${esc(o.name)}${o.active === false ? ' (désactivé)' : ''} — à régler : ${esc(window.mad(o.payable))}</option>`).join('') || '<option value="">Aucun partenaire actif</option>'}
      </select></div></div>` : '';
  let main = '';
  if (pv) {
    const cur = pv.current;
    main = `
      <div class="f">
        <div><span class="mut">Partenaire</span><br><b>${esc(pv.partner_name)}</b></div>
        <div><span class="mut">Abonné depuis le</span><br><b>${esc(window.fmtDate(cur.subscription.start_date))}</b></div>
        <div><span class="mut">Total à régler</span><br><b style="font-size:1.25rem">${window.mad(pv.payable)}</b>
          <div class="mut" style="font-size:.78rem">relevés impayés ${window.mad(pv.unpaid_total)} + mois en cours ${window.mad(cur.total)}</div></div>
      </div>
      ${pv.active === false ? '<p class="note"><b>Compte désactivé.</b> Plus aucun frais ne s’accumule. Pour le réactiver : Administration → Réactiver (l’abonnement redémarre à la date de réactivation).</p>' : ''}
      <div class="sec-head sh-1" style="margin-top:14px">Mois en cours (estimation) · ${esc(window.monthLabel(cur.period))}</div>
      <p class="note" style="margin:6px 0">${esc(window.windowLabel(cur.from, cur.to))}</p>
      ${window.billingTableHtml(cur, 'Total estimé du mois')}
      <div style="margin:8px 0"><button class="sec sm" onclick="window.exportBillingPdf('current', this)">📄 Exporter l’estimation en PDF</button></div>
      <div class="sec-head sh-2" style="margin-top:14px">Relevés mensuels</div>
      <p class="note">Un relevé est généré automatiquement à la fin de chaque mois et n’est plus modifié ensuite, même si les tarifs changent.</p>
      <div class="tw"><table>
        <tr><th>N°</th><th>Mois</th><th style="text-align:right">Total</th><th>Statut</th><th>Actions</th></tr>
        ${B.statements.map(s => `<tr>
          <td><b>${esc(s.number)}</b>${s.closed_early ? '<br><span class="badge b">Clôture anticipée</span>' : ''}${s.final ? ' <span class="badge r">Compte désactivé</span>' : ''}</td>
          <td>${esc(window.monthLabel(s.period))}<br><small class="mut">${esc(window.windowLabel(s.period_from, s.period_to))}</small></td>
          <td style="text-align:right"><b>${window.mad(s.total)}</b></td>
          <td><span class="badge ${s.status === 'Payé' ? 'g' : 'o'}">${esc(s.status)}</span></td>
          <td><button class="sec sm" data-id="${esc(s.id)}" onclick="window.exportBillingPdf(this.dataset.id, this)">📄 PDF</button>
            ${window.invFor(s.id) ? `<button class="sec sm" data-id="${esc(s.id)}" onclick="window.exportInvoicePdf(this.dataset.id, this)">🧾 Facture ${esc(window.invFor(s.id).number)}</button>`
              : (Number(s.total) > 0 ? `<button class="sec sm" data-id="${esc(s.id)}" onclick="window.issueInvoice(this.dataset.id, this)">🧾 Émettre la facture</button>` : '')}
            ${admin ? `<button class="sec sm" data-id="${esc(s.id)}" data-paid="${s.status === 'Payé' ? '0' : '1'}" onclick="window.markPaid(this.dataset.id, this.dataset.paid === '1')">${s.status === 'Payé' ? 'Marquer non payé' : 'Marquer payé'}</button>` : ''}</td>
        </tr>`).join('') || '<tr><td colspan="5" class="mut">Aucun relevé : le premier sera généré à la fin du mois en cours.</td></tr>'}
      </table></div>`;
  } else main = '<p class="mut">Aucun partenaire actif.</p>';

  const closeBox = (admin && pv && pv.active !== false) ? `
    <details class="card" style="margin-top:14px">
      <summary>🔒 Clôturer le paiement</summary>
      <p class="note">Émet immédiatement le relevé du mois jusqu’à maintenant, même avant la fin du mois.
        <b>Paiement reçu</b> : tous les relevés impayés de ce partenaire sont marqués payés, son compte reste actif et le reste du mois sera facturé normalement.
        <b>Paiement non reçu</b> : le solde reste impayé et le <b>compte du partenaire est désactivé</b> (plus de connexion).</p>
      <div class="f"><div style="grid-column:1 / -1"><label>Note (facultatif)</label><input id="cp-note" placeholder="Référence du virement / chèque, motif…"></div></div><br>
      <button onclick="window.closePayment(true, this)">✅ Paiement reçu</button>
      <button class="ko" onclick="window.closePayment(false, this)">❌ Paiement non reçu : désactiver le compte</button>
    </details>` : '';
  const r = B.rates;
  const adminBox = admin ? `
    <details class="card" style="margin-top:14px">
      <summary>⚙️ Tarifs et abonnement (administrateur)</summary>
      <p class="note">Les nouveaux tarifs s’appliquent au mois en cours et aux suivants. Les relevés déjà générés ne sont pas modifiés ; les partenaires sont notifiés.</p>
      <div class="f">
        <div><label>Abonnement mensuel (MAD)</label><input id="br-sub" type="number" min="0" step="0.01" value="${esc(r ? r.subscription_fee : 800)}"></div>
        <div><label>Vérification chèque (MAD)</label><input id="br-chq" type="number" min="0" step="0.01" value="${esc(r ? r.cheque_fee : 20)}"></div>
        <div><label>Vérification KYC (MAD)</label><input id="br-kyc" type="number" min="0" step="0.01" value="${esc(r ? r.kyc_fee : 15)}"></div>
        <div><label>Add-on juridique (MAD, montant fixe par incident)</label><input id="br-jur" type="number" min="0" step="0.01" value="${esc(r ? r.juridique_fee : 300)}"></div>
        <div><label>Add-on recouvrement (MAD, montant fixe par incident)</label><input id="br-rec" type="number" min="0" step="0.01" value="${esc(r ? r.recouvrement_fee : 350)}"></div>
      </div><br>
      <button onclick="window.saveRates(this)">Enregistrer les tarifs</button>
      ${pv ? `<hr style="border:0;border-top:1px solid var(--line);margin:14px 0">
        <div class="f" style="align-items:end">
          <div><label>Début d’abonnement de ${esc(pv.partner_name)}</label><input id="bs-start" type="date" value="${esc(pv.current.subscription.start_date || '')}"></div>
          <div><button class="sec" onclick="window.saveSubStart(this)">Modifier la date</button></div>
        </div>` : ''}
      <hr style="border:0;border-top:1px solid var(--line);margin:14px 0">
      <button class="sec" onclick="window.genStatements(this)">Générer les relevés manquants</button>
    </details>` : '';
  return picker + main + closeBox + adminBox;
};

window.rpcCall = async function(btn, name, args, okMsg, after) {
  if (btn) btn.disabled = true;
  try {
    const { data, error } = await window.supabaseClient.rpc(name, args || {});
    if (error) { window.toast('Action refusée : ' + error.message, 7000); return false; }
    if (okMsg) window.toast(typeof okMsg === 'function' ? okMsg(data) : okMsg);
    await window.loadBilling();
    if (after !== false) await window.openBilling(B.partnerId || undefined);
    return true;
  } finally { if (btn) btn.disabled = false; }
};
window.saveRates = function(btn) {
  const n = id => parseFloat(String($(id).value).replace(',', '.'));
  const v = { p_subscription: n('br-sub'), p_cheque: n('br-chq'), p_kyc: n('br-kyc'), p_jur_fee: n('br-jur'), p_rec_fee: n('br-rec') };
  if (Object.values(v).some(x => !isFinite(x) || x < 0)) { window.toast('Valeurs invalides.'); return; }
  window.rpcCall(btn, 'set_billing_rates', v, 'Tarifs enregistrés.');
};
window.saveSubStart = function(btn) {
  const d = val('bs-start');
  if (!d || !B.partnerId) { window.toast('Choisissez une date.'); return; }
  window.rpcCall(btn, 'set_subscription_start', { p_partner: B.partnerId, p_date: d }, 'Date d’abonnement mise à jour.');
};
window.closePayment = async function(received, btn) {
  const pv = B.shown;
  if (!pv || !window.isAdmin()) return;
  const msg = received
    ? `Confirmer : paiement REÇU de ${pv.partner_name} ?\nTous ses relevés impayés seront marqués payés.`
    : `Confirmer : paiement NON REÇU de ${pv.partner_name} ?\nSon compte sera DÉSACTIVÉ immédiatement.`;
  if (!confirm(msg)) return;
  const ok = await window.rpcCall(btn, 'close_billing', { p_partner: B.partnerId, p_received: received, p_note: val('cp-note') || null },
    d => received ? 'Paiement reçu : ' + window.mad(d.paid_total) + ' réglés.' : 'Paiement non reçu : compte désactivé.');
  if (ok) await window.loadDirectoryUsers();
};
window.markPaid = function(id, paid) { window.rpcCall(null, 'mark_statement_paid', { p_id: id, p_paid: paid }, paid ? 'Relevé marqué payé.' : 'Relevé marqué non payé.'); };
window.genStatements = function(btn) { window.rpcCall(btn, 'generate_monthly_statements', {}, n => n + ' relevé(s) généré(s).'); };

// which = 'current' (estimate) or a statement id
window.exportBillingPdf = async function(which, btn) {
  const pv = B.shown;
  if (!pv) return;
  const st = which === 'current' ? null : B.statements.find(s => s.id === which);
  if (which !== 'current' && !st) return;
  const d = st ? st.detail : pv.current;
  const old = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = 'PDF…'; }
  try {
    const month = window.monthLabel(d.period);
    const b = await window.pdfBuilder(st ? 'Relevé de facturation ' + st.number : 'Estimation de facturation', month.charAt(0).toUpperCase() + month.slice(1));
    b.h2(st ? 'Relevé mensuel' : 'Estimation du mois en cours (non définitive)');
    b.kv([['Partenaire', pv.partner_name], ['Période', month],
      ['Période couverte', window.windowLabel(d.from, d.to)],
      ['N° de relevé', st ? st.number : 'Estimation'], ['Statut', st ? (st.status === 'Payé' ? 'Payé' + (st.paid_at ? ' le ' + window.fmtDate(st.paid_at) : '') : 'À régler') : 'En cours'],
      ['Abonné depuis le', window.fmtDate(d.subscription.start_date)], ['Généré le', st ? window.fmtDate(st.generated_at) : window.fmtDate(new Date())]]);
    b.space(3);
    b.h2('Détail');
    const lines = window.billingLines(d);
    b.table(['Désignation', 'Détail', 'Montant (MAD)'],
      [...lines.map(l => [l.label, l.detail, window.fmtNum(l.amount)]), { bold: true, cells: ['TOTAL', '', window.fmtNum(d.total)] }],
      [48, 100, 34], ['l', 'l', 'r']);
    [[lines[3], 'Add-on juridique'], [lines[4], 'Add-on recouvrement']].forEach(([l, t]) => {
      if (l.items && l.items.length) {
        b.h2(t + ' - incidents concernés');
        b.table(['Incident', 'Client', 'Dossier', 'Base (MAD)', 'Frais (MAD)'],
          l.items.map(i => [i.ref, i.client, i.ticket, window.fmtNum(i.base), window.fmtNum(i.amount)]),
          [30, 62, 30, 30, 30], ['l', 'l', 'l', 'r', 'r']);
      }
    });
    b.text('Tarifs appliqués : abonnement ' + window.fmtNum(d.rates.subscription_fee) + ' MAD/mois, chèque ' + window.fmtNum(d.rates.cheque_fee) + ' MAD, KYC '
      + window.fmtNum(d.rates.kyc_fee) + ' MAD, add-on juridique ' + (d.rates.juridique_fee != null ? window.fmtNum(d.rates.juridique_fee) + ' MAD' : window.fmtPct(d.rates.juridique_rate)) + ', add-on recouvrement '
      + (d.rates.recouvrement_fee != null ? window.fmtNum(d.rates.recouvrement_fee) + ' MAD (montants fixes par incident)' : window.fmtPct(d.rates.recouvrement_rate)) + '.', { size: 8, color: [93, 107, 120] });
    b.finish((st ? st.number : 'Estimation-' + String(d.period).slice(0, 7)) + '-' + window.fileSafe(pv.partner_name) + '.pdf');
  } catch (e) { window.pdfFailed(e); }
  finally { if (btn) { btn.disabled = false; btn.textContent = old; } }
};

// A verification run by a PARTNER is billed to him (one row per run)
window.recordUsage = async function(kind, reference) {
  if (!window.currentUser || window.currentUser.role !== 'PARTNER' || !window.supabaseClient) return;
  const { error } = await window.supabaseClient.from('verification_usage').insert({ kind, reference: reference || null });
  if (error) console.warn('Verification usage not recorded:', error.message);
  else window.loadBilling();
};

