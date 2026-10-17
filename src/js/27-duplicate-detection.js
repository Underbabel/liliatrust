// ---------- duplicate detection (same RC, ICE or phone under another name) ----------
window._dupResolve = null;
(function() {
  const baseClose = window.closeModal;
  window.closeModal = function() {
    if (window._dupResolve) { const r = window._dupResolve; window._dupResolve = null; r({ action: 'cancel' }); }
    baseClose();
  };
})();
window.askDuplicate = function(c, dups) {
  return new Promise(resolve => {
    window._dupResolve = resolve;
    window._dupList = dups;
    window.openModal('Doublon potentiel détecté', `
      <p>« <b>${esc(c.nom)}</b> » partage des identifiants avec ${dups.length > 1 ? 'des clients existants' : 'un client existant'} sous un autre nom :</p>
      ${dups.map((d, i) => `<div class="card" style="margin:8px 0">
        <b>${esc(d.nom)}</b><br><small class="mut">Identique : ${esc((d.reasons || []).join(', '))}</small><br>
        <button class="sm" style="margin-top:8px" onclick="window.pickDuplicate(${i})">Utiliser ce client</button></div>`).join('')}
      <p class="note">Si c’est bien la même entité, utilisez le client existant pour éviter un doublon. Sinon, créez un nouveau client.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="sec" onclick="window.resolveDuplicate('create')">Créer quand même</button>
      <button class="ko" onclick="window.resolveDuplicate('cancel')">Annuler</button></div>`);
  });
};
window.resolveDuplicate = function(action, id) {
  const r = window._dupResolve; window._dupResolve = null;
  window.closeModal();
  if (r) r({ action, id });
};
window.pickDuplicate = function(i) { window.resolveDuplicate('use', window._dupList[i].id); };

// Returns the (local) client object, creating the row in Supabase if needed; null when cancelled or refused.
window.ensureClient = async function(c) {
  const nom = String(c.nom || '').trim();
  const find = () => D.clients.find(x => x.nom.toLowerCase() === nom.toLowerCase());
  const existing = find();
  if (existing) return existing;
  try {
    const { data, error } = await window.supabaseClient.rpc('find_client_duplicates', {
      p_nom: nom, p_rc: c.rcCne || null, p_ice: c.ice || null, p_phone: c.phone1 || null });
    if (error) throw error;
    if (data && data.length) {
      const r = await window.askDuplicate({ nom }, data);
      if (r.action === 'cancel') { window.toast('Opération annulée.'); return null; }
      if (r.action === 'use') {
        const hit = D.clients.find(x => x.id === r.id);
        if (hit) return hit;
        await window.loadData();
        return D.clients.find(x => x.id === r.id) || null;
      }
    }
  } catch (e) { console.warn('Duplicate check unavailable:', e.message || e); }
  const { error } = await window.supabaseClient.from('clients').insert({
    nom, type_ent: c.typeEnt || 'entreprise', rc_cne: c.rcCne,
    ice: c.ice || null, if_fiscal: c.ifFiscal || null,
    phone1: c.phone1 || null, adresse: c.adresse || null
  });
  // 23505 = unique violation: someone else just created the same client, so reload and reuse it
  if (error && error.code !== '23505') {
    console.error('Client insert failed:', error);
    window.toast('Création du client refusée : ' + error.message, 7000);
    return null;
  }
  await window.loadData();
  return find() || null;
};

