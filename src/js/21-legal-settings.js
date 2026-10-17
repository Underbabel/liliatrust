// ---------- legal settings, consent ----------
window.S = null;
window.loadSettings = async function() {
  if (!window.supabaseClient) return null;
  try {
    const { data, error } = await window.supabaseClient.from('app_settings').select('*').eq('id', 1).maybeSingle();
    if (error) throw error;
    window.S = data || null;
  } catch (e) { console.warn('Settings unavailable (run the latest SQL script):', e.message || e); window.S = null; }
  return window.S;
};
window.openLegal = function() {
  window.openModal('Mentions légales et confidentialité', `<div class="legal">${window.legalHtml()}</div>
    <p class="note">Version des conditions : ${esc((window.S && window.S.terms_version) || 1)}</p>`, true);
};
window.openLegalPublic = async function() {
  if (!window.S && window.currentUser) await window.loadSettings();
  window.openLegal();
};
// A user must accept the current version of the terms before using the platform
window.consentGate = function() {
  return new Promise(resolve => {
    const old = $('consent-gate'); if (old) old.remove();
    const g = document.createElement('div');
    g.id = 'consent-gate';
    g.innerHTML = `<div class="cg-box" role="dialog" aria-modal="true" aria-label="Conditions d’utilisation">
      <h3>Conditions d’utilisation et protection des données</h3>
      <p class="note">Avant de continuer, veuillez prendre connaissance des mentions légales et de la politique de confidentialité (loi 09-08).</p>
      <div class="cg-text legal">${window.legalHtml()}</div>
      <label class="cg-check"><input type="checkbox" id="cg-ok"> J’ai lu et j’accepte les mentions légales et la politique de confidentialité (version ${esc(window.S.terms_version)}).</label>
      <div class="cg-actions"><button class="sec" id="cg-out">Se déconnecter</button><button id="cg-go" disabled>Accepter et continuer</button></div>
    </div>`;
    document.body.appendChild(g);
    $('cg-ok').onchange = e => { $('cg-go').disabled = !e.target.checked; };
    $('cg-out').onclick = async () => { g.remove(); await window.logout(); resolve(false); };
    $('cg-go').onclick = async () => {
      $('cg-go').disabled = true;
      const { data, error } = await window.supabaseClient.rpc('accept_terms');
      if (error) { window.toast('Enregistrement du consentement impossible : ' + error.message, 7000); $('cg-go').disabled = false; return; }
      window.currentUser.consentVersion = Number(data) || window.S.terms_version;
      g.remove(); resolve(true);
    };
  });
};

