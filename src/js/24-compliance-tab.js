// ---------- compliance tab ----------
window.complianceHtml = function() {
  const s = window.S;
  if (!s) return `<div class="card"><p class="note">Les paramètres de conformité sont indisponibles : exécutez la dernière version du script SQL (section 10).</p></div>`;
  const inp = (id, label, val, type, extra) => `<div><label>${label}</label><input id="${id}" type="${type || 'text'}" value="${esc(val == null ? '' : val)}" ${extra || ''}></div>`;
  const total = D.users.filter(u => u.active).length, ok = D.users.filter(u => u.active && (u.consentVersion || 0) >= s.terms_version).length;
  return `
  <div class="card">
    <h3>Informations légales de l’éditeur</h3>
    <p class="note">Elles alimentent les mentions légales et les factures. La raison sociale, l’ICE et l’adresse sont obligatoires pour émettre une facture.</p>
    <div class="f">
      ${inp('st-legal_name', 'Raison sociale', s.legal_name)}${inp('st-legal_form', 'Forme juridique (SARL, SA…)', s.legal_form)}
      ${inp('st-ice', 'ICE', s.ice)}${inp('st-if_fiscal', 'Identifiant fiscal (IF)', s.if_fiscal)}
      ${inp('st-rc', 'Registre de commerce (RC)', s.rc)}${inp('st-patente', 'Patente / taxe professionnelle', s.patente)}
      ${inp('st-address', 'Adresse', s.address)}${inp('st-city', 'Ville', s.city)}
      ${inp('st-phone', 'Téléphone', s.phone)}${inp('st-email', 'Email', s.email, 'email')}
      ${inp('st-rib', 'RIB (pour les virements)', s.rib)}${inp('st-vat_rate', 'Taux de TVA (%)', s.vat_rate, 'number', 'min="0" max="100" step="0.01"')}
      <div style="grid-column:1 / -1"><label>Conditions de paiement (pied de facture)</label><input id="st-payment_terms" value="${esc(s.payment_terms || '')}"></div>
    </div>
    <h3 style="margin-top:18px">Loi 09-08 et conservation des données</h3>
    <div class="f">
      ${inp('st-cndp_receipt', 'N° de récépissé CNDP', s.cndp_receipt)}${inp('st-dpo_email', 'Contact pour exercer les droits (email)', s.dpo_email, 'email')}
      ${inp('st-retention_months', 'Conservation (mois, 6 à 240)', s.retention_months, 'number', 'min="6" max="240" step="1"')}
    </div><br>
    <button onclick="window.saveSettings(this)">Enregistrer</button>
  </div>
  <div class="card">
    <h3>Conditions d’utilisation (consentement)</h3>
    <p>Version actuelle : <b>${esc(s.terms_version)}</b> · Acceptée par <b>${ok}</b> utilisateur(s) actif(s) sur <b>${total}</b>.</p>
    <p class="note">Publier une nouvelle version oblige chaque utilisateur à accepter de nouveau à sa prochaine connexion. À faire après toute modification des mentions légales.</p>
    <button class="sec" onclick="window.openLegal()">Voir les mentions légales</button>
    <button class="sec" onclick="window.bumpTerms(this)">Publier une nouvelle version</button>
  </div>
  <div class="card">
    <h3>Durée de conservation</h3>
    <p class="note">Sont concernés les clients sans activité depuis plus de ${esc(s.retention_months)} mois dont tous les incidents sont clôturés (Régularisé / Rejeté). Ils sont anonymisés ; les lignes du journal plus anciennes sont supprimées.</p>
    <button class="sec" onclick="window.showRetention(this)">Rechercher les dossiers à anonymiser</button>
    <div id="ret-box" style="margin-top:10px"></div>
  </div>
  <div class="card">
    <h3>Anonymiser ou effacer un client</h3>
    <p class="note">Droit à l’effacement. <b>Anonymiser</b> : l’identité (nom, RC, ICE, téléphones, adresse, RIB), les descriptions et les pièces jointes sont retirées, les montants et statuts restent pour la comptabilité. <b>Effacer</b> : le client, ses incidents, ses dossiers et ses pièces sont supprimés définitivement.</p>
    <div class="f" style="align-items:end">
      <div style="grid-column:1 / -1"><label>Client</label><select id="gdpr-client">${D.clients.map(c => `<option value="${esc(c.id)}">${esc(c.nom)}${c.anonymizedAt ? ' (anonymisé)' : ''} — ${esc(c.rcCne)}</option>`).join('')}</select></div>
    </div><br>
    <button class="sec" id="gdpr-anon" onclick="window.anonymizeClient(document.getElementById('gdpr-client').value, this)">Anonymiser</button>
    <button class="ko" id="gdpr-erase" onclick="window.eraseClient(document.getElementById('gdpr-client').value, this)">Effacer définitivement</button>
  </div>
  <div class="card tw">
    <h3>Doublons potentiels</h3>
    <p class="note">Même RC/CNE, ICE ou téléphone saisi sous des noms différents.</p>
    <div id="dup-box"><p class="mut">Chargement…</p></div>
  </div>`;
};
window.loadCompliance = async function() {
  await window.loadSettings();
  const v = $('v'); if (v && window._adminTab === 'compliance') v.innerHTML = window.V.admin();
  if (!window.supabaseClient) return;
  const { data, error } = await window.supabaseClient.rpc('duplicate_clients');
  const box = $('dup-box'); if (!box) return;
  if (error) { box.innerHTML = '<p class="mut">Indisponible : ' + esc(error.message) + '</p>'; return; }
  const rows = data || [];
  box.innerHTML = rows.length ? `<table><tr><th>Champ</th><th>Valeur</th><th>Client</th></tr>${rows.map(r => `<tr><td>${esc(r.field)}</td><td>${esc(r.value)}</td><td>${esc(r.nom)}</td></tr>`).join('')}</table>` : '<p class="mut">Aucun doublon détecté.</p>';
};
window.saveSettings = async function(btn) {
  const g = id => ($('st-' + id) ? $('st-' + id).value.trim() : '');
  const row = {};
  ['legal_name', 'legal_form', 'ice', 'if_fiscal', 'rc', 'patente', 'address', 'city', 'phone', 'email', 'rib', 'payment_terms', 'cndp_receipt', 'dpo_email'].forEach(k => { row[k] = g(k) || null; });
  if (!row.payment_terms) row.payment_terms = 'Paiement à réception de la facture.';
  const vat = Number(g('vat_rate')), ret = Number(g('retention_months'));
  if (!(vat >= 0 && vat <= 100)) { window.toast('Taux de TVA invalide (0 à 100).'); return; }
  if (!(Number.isInteger(ret) && ret >= 6 && ret <= 240)) { window.toast('Conservation : un nombre entier de mois entre 6 et 240.'); return; }
  if (row.email && !isEmail(row.email)) { window.toast('Email invalide.'); return; }
  if (row.dpo_email && !isEmail(row.dpo_email)) { window.toast('Email de contact invalide.'); return; }
  row.vat_rate = vat; row.retention_months = ret;
  if (btn) btn.disabled = true;
  const { data, error } = await window.supabaseClient.from('app_settings').update(row).eq('id', 1).select();
  if (btn) btn.disabled = false;
  if (error || !data || !data.length) { window.toast('Enregistrement refusé : ' + (error ? error.message : 'droits insuffisants'), 7000); return; }
  window.S = data[0];
  window.toast('Paramètres enregistrés.');
};
window.bumpTerms = async function(btn) {
  if (!confirm('Tous les utilisateurs devront accepter de nouveau les conditions à leur prochaine connexion. Continuer ?')) return;
  if (btn) btn.disabled = true;
  const { data, error } = await window.supabaseClient.rpc('bump_terms_version');
  if (btn) btn.disabled = false;
  if (error) { window.toast('Action refusée : ' + error.message, 7000); return; }
  window.toast('Nouvelle version publiée : ' + data + '.');
  await window.loadCompliance();
};
// Removes the stored files of a client (the database rows are removed by anonymize_client / erase_client)
window.purgeClientFiles = async function(clientId) {
  const c = D.clients.find(x => x.id === clientId);
  const paths = c ? c.inc.flatMap(i => i.files.map(f => f.path)) : [];
  for (let i = 0; i < paths.length; i += 100) {
    try { await window.supabaseClient.storage.from('incident-files').remove(paths.slice(i, i + 100)); } catch (e) { console.warn('Storage purge failed:', e); }
  }
  return paths.length;
};
window.anonymizeClient = async function(id, btn) {
  const c = D.clients.find(x => x.id === id);
  if (!window.isAdmin() || !c) return;
  if (c.anonymizedAt) { window.toast('Ce client est déjà anonymisé.'); return; }
  if (!confirm('Anonymiser « ' + c.nom + ' » ? Identité, descriptions et pièces jointes seront retirées de façon irréversible.')) return;
  if (btn) btn.disabled = true;
  await window.purgeClientFiles(id);
  const { error } = await window.supabaseClient.rpc('anonymize_client', { p_id: id });
  if (btn) btn.disabled = false;
  if (error) { window.toast('Anonymisation refusée : ' + error.message, 7000); return; }
  window.toast('Client anonymisé.');
  await window.loadData();
  window.go('admin'); const f = $('fi'); if (f) f.innerHTML = '';
};
window.eraseClient = async function(id, btn) {
  const c = D.clients.find(x => x.id === id);
  if (!window.isAdmin() || !c) return;
  const word = prompt('Effacement définitif de « ' + c.nom + ' » : le client, ses ' + c.inc.length + ' incident(s), ses dossiers et ses pièces seront supprimés.\nTapez EFFACER pour confirmer.');
  if (String(word || '').trim().toUpperCase() !== 'EFFACER') { window.toast('Effacement annulé.'); return; }
  if (btn) btn.disabled = true;
  await window.purgeClientFiles(id);
  const { error } = await window.supabaseClient.rpc('erase_client', { p_id: id });
  if (btn) btn.disabled = false;
  if (error) { window.toast('Effacement refusé : ' + error.message, 7000); return; }
  window.toast('Client effacé.');
  await window.loadData();
  window.go(window._adminTab === 'compliance' ? 'admin' : 'clients'); const f = $('fi'); if (f) f.innerHTML = '';
};
window.showRetention = async function(btn) {
  if (btn) btn.disabled = true;
  const { data, error } = await window.supabaseClient.rpc('retention_candidates');
  if (btn) btn.disabled = false;
  const box = $('ret-box'); if (!box) return;
  if (error) { box.innerHTML = '<p class="mut">Indisponible : ' + esc(error.message) + '</p>'; return; }
  window._retIds = (data || []).map(r => r.id);
  box.innerHTML = window._retIds.length
    ? `<div class="tw"><table><tr><th>Client</th><th>Dernière activité</th></tr>${data.map(r => `<tr><td>${esc(r.nom)}</td><td>${esc(window.fmtDate(r.last_activity))}</td></tr>`).join('')}</table></div><br>
       <button class="ko" onclick="window.applyRetention(this)">Anonymiser ces ${window._retIds.length} client(s) et purger le journal ancien</button>`
    : '<p class="mut">Aucun client à anonymiser. Le journal plus ancien que la durée de conservation sera purgé à la prochaine application.</p><button class="sec" onclick="window.applyRetention(this)">Purger le journal ancien</button>';
};
window.applyRetention = async function(btn) {
  if (!confirm('Appliquer la politique de conservation ? Cette opération est irréversible.')) return;
  if (btn) btn.disabled = true;
  for (const id of (window._retIds || [])) await window.purgeClientFiles(id);
  const { data, error } = await window.supabaseClient.rpc('apply_retention');
  if (btn) btn.disabled = false;
  if (error) { window.toast('Opération refusée : ' + error.message, 7000); return; }
  window.toast(data.anonymized + ' client(s) anonymisé(s), ' + data.audit_deleted + ' ligne(s) de journal supprimée(s).', 6000);
  await window.loadData(); window.go('admin');
};

// ======================================================================================
// v9 : Rapports mensuels (PDF) et factures officielles
// ======================================================================================
window.nombreEnLettres = function(n) {
  const U = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf'];
  const T = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante'];
  const b100 = (x, fin) => {
    if (x < 20) return U[x];
    const d = Math.floor(x / 10), u = x % 10;
    if (d === 7) return u === 1 ? 'soixante et onze' : 'soixante-' + U[10 + u];
    if (d === 9) return 'quatre-vingt-' + U[10 + u];
    if (d === 8) return u === 0 ? (fin ? 'quatre-vingts' : 'quatre-vingt') : 'quatre-vingt-' + U[u];
    if (u === 0) return T[d];
    return u === 1 ? T[d] + ' et un' : T[d] + '-' + U[u];
  };
  const b1000 = (x, fin) => {
    const c = Math.floor(x / 100), r = x % 100;
    let s = c === 0 ? '' : (c === 1 ? 'cent' : U[c] + ' cent') + (c > 1 && r === 0 && fin ? 's' : '');
    if (r > 0) s += (s ? ' ' : '') + b100(r, fin);
    return s;
  };
  const int = x => {
    if (x === 0) return 'zéro';
    const parts = [];
    const mrd = Math.floor(x / 1e9), mio = Math.floor(x / 1e6) % 1000, mil = Math.floor(x / 1e3) % 1000, rest = x % 1000;
    if (mrd) parts.push(mrd === 1 ? 'un milliard' : b1000(mrd, true) + ' milliards');
    if (mio) parts.push(mio === 1 ? 'un million' : b1000(mio, true) + ' millions');
    if (mil) parts.push(mil === 1 ? 'mille' : b1000(mil, false) + ' mille');
    if (rest) parts.push(b1000(rest, true));
    return parts.join(' ');
  };
  const v = Math.round(Math.abs(Number(n) || 0) * 100);
  const dh = Math.floor(v / 100), ct = v % 100;
  return int(dh) + (dh > 0 && dh % 1e6 === 0 ? ' de' : '') + ' dirham' + (dh > 1 ? 's' : '') + (ct ? ' et ' + int(ct) + ' centime' + (ct > 1 ? 's' : '') : '');
};

