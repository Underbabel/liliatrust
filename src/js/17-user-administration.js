// ---------- user administration (Edge Functions, ADMIN only) ----------
window.addUser = async function() {
  if (!window.isAdmin()) { window.toast('Action réservée aux administrateurs.'); return; }
  const name = val('new-uname'), email = val('new-uemail').toLowerCase(), password = $('new-upass').value;
  const phone = val('new-uphone'), adresse = val('new-uadresse'), role = $('new-urole').value, industry = $('new-uindustry').value;

  if (!name || !email || !password) { window.toast('Veuillez remplir le nom, l’email et le mot de passe initial.'); return; }
  if (!isEmail(email)) { window.toast('Email invalide.'); return; }
  if (password.length < 10) { window.toast('Le mot de passe doit contenir au moins 10 caractères.'); return; }
  if (role === 'PARTNER' && !industry) { window.toast('Le secteur d’activité est obligatoire pour un partenaire.'); return; }
  if (!window.supabaseClient) { window.toast('Supabase est indisponible.'); return; }

  try {
    const { data, error } = await window.supabaseClient.functions.invoke('admin-create-user', {
      body: { name, email, password, phone, adresse, role, industry }
    });
    if (error || !data?.success) {
      console.error('User creation failed:', error || data);
      window.toast('Création refusée : ' + await window.fnError(error, data, 'admin-create-user'), 8000);
      return;
    }
    window.log('Création utilisateur ' + email + ' (' + role + ')');
    window.toast('Utilisateur créé.');
    await window.loadDirectoryUsers();
    window.go('admin');
  } catch (err) {
    console.error(err);
    window.toast('Impossible de créer l’utilisateur : ' + (err.message || 'erreur réseau'), 8000);
  }
};

// One Edge Function for every change: profile, role, activation, password
window.adminUpdateUser = async function(userId, payload, okMsg) {
  if (!window.isAdmin()) { window.toast('Action réservée aux administrateurs.'); return false; }
  try {
    const { data, error } = await window.supabaseClient.functions.invoke('admin-update-user', { body: { userId, ...payload } });
    if (error || !data?.success) {
      console.error('User update failed:', error || data);
      window.toast('Modification refusée : ' + await window.fnError(error, data, 'admin-update-user'), 8000);
      return false;
    }
    window.closeModal();
    window.toast(okMsg || 'Utilisateur mis à jour.');
    await window.loadDirectoryUsers();
    return true;
  } catch (err) {
    console.error(err);
    window.toast('Modification impossible : ' + (err.message || 'erreur réseau'), 8000);
    return false;
  }
};
window.openUserEdit = function(id) {
  const u = D.users.find(x => x.id === id);
  if (!u) return;
  window.openModal('Modifier : ' + (u.name || u.email), `
    <div class="f">
      <div><label>Nom complet</label><input id="ue-name" value="${esc(u.name)}"></div>
      <div><label>Email (non modifiable)</label><input value="${esc(u.email)}" disabled></div>
      <div><label>Téléphone</label><input id="ue-phone" value="${esc(u.phone)}"></div>
      <div><label>Adresse</label><input id="ue-adresse" value="${esc(u.adresse)}"></div>
      <div><label>Rôle</label><select id="ue-role">${['ADMIN','PARTNER','AGENT'].map(r => `<option${r === u.role ? ' selected' : ''}>${r}</option>`).join('')}</select></div>
      <div><label>Secteur d’activité (obligatoire pour PARTNER)</label><select id="ue-industry">${window.sectorOptions(u.industry)}</select></div>
    </div><br>
    <button data-id="${esc(u.id)}" onclick="window.saveUserEdit(this.dataset.id)">Enregistrer</button>`);
};
window.saveUserEdit = function(id) {
  const role = $('ue-role').value, industry = $('ue-industry').value;
  if (!val('ue-name')) { window.toast('Le nom est obligatoire.'); return; }
  if (role === 'PARTNER' && !industry) { window.toast('Le secteur d’activité est obligatoire pour un partenaire.'); return; }
  window.adminUpdateUser(id, { name: val('ue-name'), phone: val('ue-phone'), adresse: val('ue-adresse'), role, industry }, 'Utilisateur mis à jour.');
};
window.openUserPwd = function(id) {
  const u = D.users.find(x => x.id === id);
  if (!u) return;
  window.openModal('Nouveau mot de passe : ' + (u.name || u.email), `
    <div class="f"><div><label>Nouveau mot de passe (10 caractères minimum)</label><input id="up-pass" type="password" autocomplete="new-password"></div></div>
    <p class="note">Communiquez-le à l’utilisateur par un canal sûr ; il pourra le changer dans « Mon compte ».</p><br>
    <button data-id="${esc(u.id)}" onclick="window.saveUserPwd(this.dataset.id)">Réinitialiser</button>`);
};
window.saveUserPwd = function(id) {
  const p = $('up-pass').value;
  if (p.length < 10) { window.toast('Le mot de passe doit contenir au moins 10 caractères.'); return; }
  window.adminUpdateUser(id, { password: p }, 'Mot de passe réinitialisé.');
};
window.toggleUserActive = function(id) {
  const u = D.users.find(x => x.id === id);
  if (!u || u.id === currentUser.id) return;
  if (u.active && !confirm(`Désactiver le compte de ${u.name} (${u.email}) ? Il ne pourra plus se connecter.`)) return;
  window.adminUpdateUser(id, { active: !u.active }, u.active ? 'Compte désactivé.' : 'Compte réactivé.');
};

