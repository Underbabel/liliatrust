// ---------- my account ----------
window.openAccount = function() {
  const u = window.currentUser;
  if (!u) return;
  window.openModal('Mon compte', `
    <p><b>Nom :</b> ${esc(u.name)}<br><b>Email :</b> ${esc(u.email)}<br><b>Rôle :</b> ${esc(u.role)}</p>
    <h4 style="margin:14px 0 6px">Changer mon mot de passe</h4>
    <div class="f">
      <div><label>Nouveau mot de passe (10 caractères minimum)</label><input id="acc-p1" type="password" autocomplete="new-password"></div>
      <div><label>Confirmer</label><input id="acc-p2" type="password" autocomplete="new-password"></div>
    </div><br>
    <button onclick="window.changeMyPassword(this)">Changer le mot de passe</button>
    ${u.role === 'PARTNER' ? window.activityFormHtml(u) : ''}`);
};
window._logoData = null;
window.activityFormHtml = u => {
  window._logoData = window.safeLogo(u.logo) || '';
  return `<hr style="border:0;border-top:1px solid var(--line);margin:16px 0">
    <h4 style="margin:0 0 6px">Mon activité</h4>
    <p class="note">Ces informations sont visibles par les autres membres du réseau dans l’annuaire des partenaires.</p>
    <div class="f">
      <div><label>Site web</label><input id="acc-web" type="url" placeholder="https://www.exemple.ma" maxlength="300" value="${esc(u.website || '')}"></div>
      <div><label>Téléphone</label><input id="acc-phone" type="tel" maxlength="40" value="${esc(u.phone || '')}"></div>
      <div><label>Email de contact</label><input id="acc-cmail" type="email" maxlength="200" value="${esc(u.contactEmail || '')}" placeholder="${esc(u.email)}"></div>
      <div><label>Logo (PNG, JPEG ou WebP)</label><input id="acc-logo" type="file" accept="image/png,image/jpeg,image/webp" onchange="window.pickLogo(this)"></div>
    </div>
    <div style="display:flex;gap:12px;align-items:center;margin:10px 0">
      <img id="acc-logo-prev" class="plogo" alt="Logo" style="${window._logoData ? '' : 'display:none'}" ${window._logoData ? `src="${esc(window._logoData)}"` : ''}>
      <button class="sec sm" id="acc-logo-del" style="${window._logoData ? '' : 'display:none'}" onclick="window.clearLogo()">Retirer le logo</button>
    </div>
    <label>Description de l’activité</label>
    <textarea id="acc-desc" rows="4" maxlength="1500" style="width:100%">${esc(u.description || '')}</textarea><br><br>
    <button onclick="window.saveActivity(this)">Enregistrer mon activité</button>`;
};
window.clearLogo = function() {
  window._logoData = '';
  const i = $('acc-logo-prev'); if (i) i.style.display = 'none';
  const d = $('acc-logo-del'); if (d) d.style.display = 'none';
  const f = $('acc-logo'); if (f) f.value = '';
};
// Logo is resized in the browser (max 160 px) so that it stays a few KB
window.pickLogo = function(input) {
  const f = input.files && input.files[0];
  if (!f) return;
  if (!/^image\/(png|jpeg|webp)$/.test(f.type)) { window.toast('Format non pris en charge (PNG, JPEG ou WebP).'); input.value = ''; return; }
  if (f.size > 5 * 1024 * 1024) { window.toast('Image trop volumineuse (5 Mo maximum).'); input.value = ''; return; }
  const fr = new FileReader();
  fr.onerror = () => window.toast('Lecture de l’image impossible.');
  fr.onload = () => {
    const img = new Image();
    img.onerror = () => window.toast('Image illisible.');
    img.onload = () => {
      const k = Math.min(1, 160 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      window._logoData = c.toDataURL('image/png');
      const p = $('acc-logo-prev'); p.src = window._logoData; p.style.display = '';
      $('acc-logo-del').style.display = '';
    };
    img.src = fr.result;
  };
  fr.readAsDataURL(f);
};
window.saveActivity = async function(btn) {
  const u = window.currentUser;
  const web = val('acc-web'), mail = val('acc-cmail'), phone = val('acc-phone'), desc = $('acc-desc').value.trim();
  if (web && !/^https?:\/\/[^\s]+$/i.test(web)) { window.toast('Site web invalide : commencez par http:// ou https://.'); return; }
  if (mail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) { window.toast('Email de contact invalide.'); return; }
  if (phone && !/^[0-9+()./ -]{3,40}$/.test(phone)) { window.toast('Téléphone invalide.'); return; }
  if (btn) btn.disabled = true;
  const { error } = await window.supabaseClient.rpc('update_my_profile', {
    p_phone: phone, p_contact_email: mail, p_website: web, p_description: desc, p_logo: window._logoData || ''
  });
  if (btn) btn.disabled = false;
  if (error) { window.toast('Enregistrement refusé : ' + error.message, 7000); return; }
  Object.assign(u, { phone, contactEmail: mail, website: web, description: desc, logo: window._logoData || '' });
  const d = D.users.find(x => x.id === u.id);
  if (d) Object.assign(d, { phone, contactEmail: mail, website: web, description: desc, logo: window._logoData || '' });
  window.closeModal();
  window.toast('Informations de l’activité enregistrées.');
  const a = document.querySelector('nav a.on');
  if (a && a.dataset.p === 'dash') window.go('dash');
};
window.changeMyPassword = async function(btn) {
  const p1 = $('acc-p1').value, p2 = $('acc-p2').value;
  if (p1.length < 10) { window.toast('Le mot de passe doit contenir au moins 10 caractères.'); return; }
  if (p1 !== p2) { window.toast('Les deux mots de passe ne correspondent pas.'); return; }
  if (btn) btn.disabled = true;
  const { error } = await window.supabaseClient.auth.updateUser({ password: p1 });
  if (btn) btn.disabled = false;
  if (error) { window.toast('Changement refusé : ' + error.message, 7000); return; }
  window.log('Changement de mot de passe');
  window.closeModal();
  window.toast('Mot de passe modifié.');
};

