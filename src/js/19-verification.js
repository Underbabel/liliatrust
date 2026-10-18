// ---------- verification (simulated until the real APIs are connected) ----------
window.api = {
  async infocheck(c) {
    await new Promise(r => setTimeout(r, 450));
    const d = +String(c.numero || '').slice(-1) || 0;
    const known = D.clients.find(x => x.rib && x.rib === c.rib && x.inc.length);
    if (known || d >= 8) return { s: 'r', t: 'Anomalie détectée', d: known ? 'Le compte apparaît dans des incidents déclarés.' : 'Compte signalé inactif.' };
    if (d >= 6) return { s: 'o', t: 'Attention requise', d: 'Cohérence partielle.' };
    return { s: 'g', t: 'Vérification favorable', d: 'Chèque cohérent, aucun incident.' };
  },
  async ompic(q) {
    await new Promise(r => setTimeout(r, 450));
    return D.ompic.find(x => x.ice === q.ice || x.rc === q.rc) || null;
  }
};

window.tab = function(t){
  const tb = $('tb');
  if (!tb) return;
  if (t == 'c') {
    tb.innerHTML = `<div class="card cheque-panel">
      <h3>Vérification Chèque</h3>
      <div class="f">
        <div><label>Type d'entité *</label><select id="chk-type"><option value="entreprise">Entreprise</option><option value="individu">Individu</option></select></div>
        <div><label>Nom *</label><input id="chk-entity" placeholder="Nom de l'entité" required></div>
        <div><label>RC/CNE *</label><input id="chk-rc" placeholder="RC ou CNE" required></div>
        <div><label>ICE</label><input id="chk-ice" placeholder="ICE"></div>
        <div><label>Téléphone *</label><input id="chk-phone1" placeholder="Téléphone" required></div>
        <div><label>Adresse *</label><input id="chk-adresse" placeholder="Adresse" required></div>
        <div><label>N° chèque</label><input id="cn" placeholder="N° chèque"></div>
        <div><label>RIB</label><input id="cr" placeholder="RIB"></div>
        <div><label>Montant (MAD)</label><input id="ca" type="number" placeholder="Montant"></div>
      </div><br>
      <button onclick="window.chk()">Vérifier le chèque</button><div id="rs"></div>
    </div>`;
  } else {
    tb.innerHTML = `<div class="card" style="border-top:4px solid var(--sf)">
      <h3>KYC Entreprise (OMPIC)</h3>
      <div class="f">
        <div><label>Nom *</label><input id="kyc-name" placeholder="Nom entreprise" required></div>
        <div><label>RC/CNE *</label><input id="kyc-rc" placeholder="RC" required></div>
        <div><label>ICE *</label><input id="ki" placeholder="ICE" required></div>
        <div><label>Téléphone *</label><input id="kyc-phone1" placeholder="Téléphone" required></div>
        <div style="grid-column: 1 / -1;"><label>Adresse *</label><input id="kyc-adresse" placeholder="Adresse" required></div>
      </div>
      <p class="note">Essayez l’ICE 002301100000041.</p>
      <button onclick="window.kyc()">Lancer le KYC</button><div id="rs"></div>
    </div>`;
  }
};

window.chk = async function(){
  const entity = val('chk-entity'), rcCne = val('chk-rc'), phone1 = val('chk-phone1'), adresse = val('chk-adresse');
  if (!entity || !rcCne || !phone1 || !adresse) { window.toast('Remplir les champs obligatoires (*)'); return; }

  const rs = $('rs');
  if (rs) rs.innerHTML = '<p>Vérification…</p>';
  const r = await window.api.infocheck({ numero: val('cn'), rib: (val('cr') || '').replace(/\s/g, '') });
  stats.cheq++;
  window.recordUsage('CHEQUE', val('cn') || entity);

  const client = await window.ensureClient({ nom: entity, typeEnt: $('chk-type').value, rcCne, ice: val('chk-ice'), phone1, adresse });
  if (client && (r.s === 'r' || r.s === 'o')) {
    const amt = +$('ca').value || 10000;
    const created = await window.insertIncident(client, {
      cat: 'Chèques', type: r.t, mTot: amt, mPaye: 0, retard: 5, ref: val('cn'),
      d: new Date().toISOString().slice(0, 10), workflow: r.s === 'r' ? 'Confirmé' : 'En vérification', origin: 'verification'
    });
    if (created) window.toast(r.s === 'r'
      ? '⚠️ Incident réseau confirmé suite au rejet de chèque ! Réf : ' + created.ref
      : '⚠️ Incident réseau à vérifier suite à l’alerte chèque ! Réf : ' + created.ref);
  }
  if (rs) rs.innerHTML = `<div class="res ${esc(r.s)}"><b>${{g:'🟢',o:'🟠',r:'🔴'}[r.s]} ${esc(r.t)}</b><br>${esc(r.d)}</div>`;
};

window.kyc = async function(){
  const name = val('kyc-name'), rcCne = val('kyc-rc'), ice = val('ki'), phone1 = val('kyc-phone1'), adresse = val('kyc-adresse');
  if (!name || !rcCne || !ice || !phone1 || !adresse) { window.toast('Remplir les champs obligatoires (*)'); return; }

  const rs = $('rs');
  if (rs) rs.innerHTML = '<p>Interrogation OMPIC…</p>';
  const r = await window.api.ompic({ ice, rc: rcCne });
  stats.kyc++;
  window.recordUsage('KYC', ice);

  const client = await window.ensureClient({ nom: name, typeEnt: 'entreprise', rcCne, ice, phone1, adresse });
  if (!r) {
    if (client) await window.insertIncident(client, {
      cat: 'Risques liés à la situation du client', type: "Cessation d'activité",
      mTot: 0, mPaye: 0, retard: 0, d: new Date().toISOString().slice(0, 10), workflow: 'En vérification', origin: 'verification'
    });
    if (rs) rs.innerHTML = `<div class="res r"><b>🔴 Entreprise introuvable / non active</b><br>Converti en incident réseau de vigilance.</div>`;
  } else {
    if (rs) rs.innerHTML = `<div class="res g"><b>🟢 Entreprise trouvée et validée</b><br>${esc(r.nom)} (${esc(r.forme)}) · RC ${esc(r.rc)} · ICE ${esc(r.ice)}</div>`;
  }
};

