// ---------- authentication ----------
window.loadProfile = uid => window.supabaseClient.from('profiles').select('*').eq('id', uid).maybeSingle();
window.checkProfile = function(profile, profileError, email) {
  if (profileError) return { error: 'Erreur de lecture du profil : ' + (profileError.message || 'accès refusé (RLS ?)') };
  if (!profile) return { error: 'Aucun profil trouvé pour ce compte (profiles.id doit être égal à auth.users.id) ou lecture bloquée par RLS.' };
  if (profile.active !== true) return { error: 'Accès refusé : compte désactivé.' };
  const role = String(profile.role || '').toUpperCase();
  if (!['ADMIN', 'PARTNER', 'AGENT'].includes(role)) return { error: 'Accès refusé : rôle utilisateur invalide.' };
  if (!window.appRoleAllowed(role)) return { blocked: true, error: 'Accès refusé : l’application mobile est réservée aux partenaires et aux administrateurs. Utilisez la plateforme web (app.liliatrust.com).' };
  return { user: {
    id: profile.id, name: profile.name || email || profile.email, email: profile.email || email,
    phone: profile.phone || '', adresse: profile.adresse || '', role, industry: profile.industry || '', active: true,
    website: profile.website || '', description: profile.description || '', contactEmail: profile.contact_email || '', logo: profile.logo_data || '',
    consentVersion: Number(profile.consent_version) || 0
  } };
};

window.handleLogin = async function(e) {
  if (e) e.preventDefault();
  const email = (val('login-email')).toLowerCase();
  const password = $('login-pass') ? $('login-pass').value : '';
  const button = $('login-btn');
  const remember = !!($('remember-me') && $('remember-me').checked);

  if (!email || !password) { window.toast('Veuillez remplir l’email et le mot de passe.'); return; }
  if (remember !== window._clientRemember) window.makeClient(remember);
  window.setRemember(remember);
  if (!window.supabaseClient) { window.toast('Service d’authentification indisponible. Réessayez plus tard.'); return; }

  if (button) { button.disabled = true; button.textContent = 'Connexion…'; }
  try {
    const { data: authData, error: authError } = await window.supabaseClient.auth.signInWithPassword({ email, password });
    if (authError || !authData?.user) {
      console.error('Auth error:', authError);
      window.toast('Identifiants incorrects ou compte non activé.');
      return;
    }
    window.purgeSessions(remember ? window.sessionStorage : window.localStorage);
    const { data: profile, error: profileError } = await window.loadProfile(authData.user.id);
    const chk = window.checkProfile(profile, profileError, email);
    if (chk.error) {
      console.error('Profile check failed:', chk.error, 'uid:', authData.user.id);
      await window.supabaseClient.auth.signOut();
      window.toast(chk.error, 7000);
      return;
    }
    await window.enterApp(chk.user, true);
  } catch (err) {
    console.error('Login error:', err);
    window.toast('Erreur de connexion. Vérifiez la configuration Supabase.');
  } finally {
    if (button) { button.disabled = false; button.textContent = 'Se connecter'; }
  }
};

window.getNavItems = function() {
  const items = [['dash','◈ Dashboard'],['verif','✓ Vérification'],['inc','⚑ Incidents'],['clients','☰ Clients']];
  if (window.isStaff() && !window.isAppMode()) items.push(['Juridique','⚖ Juridique'],['Recouvrement','↺ Recouvrement']); // handling workflows stay on the web platform
  items.push(['rapports','▤ Rapports']);
  if (window.isAdmin()) items.push(['admin','⚙ Administration']);
  return items;
};

window.renderNav = function() {
  const user = window.currentUser; if (!user) return;
  $('nav').innerHTML = `<div class="brand-container" role="link" tabindex="0" title="Dashboard" onclick="window.go('dash')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();window.go('dash')}"><b><span class="lt-w">LiliaTrust</span> <span class="lt-pro">Pro</span></b><div class="role-badge">${esc(user.role)}</div></div>` +
    window.getNavItems().map(n => { const i = n[1].indexOf(' '); return `<a tabindex="0" data-p="${n[0]}" onclick="window.go('${n[0]}')"><i class="ni">${n[1].slice(0, i)}</i><span>${n[1].slice(i + 1)}</span></a>`; }).join('') +
    `<div class="nav-foot">Plateforme propulsée par<br><b>LiliaTrust Africa</b><br>Tous droits réservés</div>`;
};
window.enterApp = async function(user, fresh) {
  window.currentUser = user;
  D.users = [user];
  await window.loadSettings();
  if (window.S && (user.consentVersion || 0) < Number(window.S.terms_version || 1)) {
    const ok = await window.consentGate();
    if (!ok) return;
  }
  window.fillUserMenu();
  window.renderGreeting();
  $('auth-screen').style.display = 'none';
  $('app').classList.add('on');
  window.renderNav();
  if (fresh) {
    window.toast('Connexion réussie : ' + user.role);
    window.log('Connexion réussie (' + user.role + ')');
  }
  await window.loadData();
  window.go('dash');
  window.runSla();
  window.loadBilling();
  await window.loadDirectoryUsers();
  window.startNotifications();
  window.startIdleTimer();
};

// Resume an existing session after a page refresh
window.tryResume = async function() {
  const c = window.supabaseClient;
  if (!c) return;
  try {
    const { data } = await c.auth.getSession();
    const s = data && data.session;
    if (!s) return;
    const { data: profile, error } = await window.loadProfile(s.user.id);
    const chk = window.checkProfile(profile, error, s.user.email);
    if (chk.error) { await c.auth.signOut(); if (chk.blocked) window.toast(chk.error, 8000); return; }
    await window.enterApp(chk.user, false);
  } catch (e) { console.warn('Session resume failed:', e); }
};

// Without "Rester connecté": sign out after 30 minutes of inactivity
window.IDLE_MS = 30 * 60 * 1000;
window.stopIdleTimer = function() {
  clearTimeout(window._idleT);
  if (window._idleReset) {
    ['click', 'keydown', 'mousemove', 'touchstart'].forEach(ev => document.removeEventListener(ev, window._idleReset));
    window._idleReset = null;
  }
};
window.startIdleTimer = function() {
  window.stopIdleTimer();
  if (window.getRemember()) return;
  const reset = () => {
    clearTimeout(window._idleT);
    window._idleT = setTimeout(() => { window.toast('Session expirée après 30 minutes d’inactivité.', 7000); window.logout(); }, window.IDLE_MS);
  };
  window._idleReset = reset;
  ['click', 'keydown', 'mousemove', 'touchstart'].forEach(ev => document.addEventListener(ev, reset, { passive: true }));
  reset();
};

window.logout = async function() {
  try { await window.log('Déconnexion'); } catch (e) {}
  window.stopIdleTimer();
  window.stopNotifications();
  if (window.supabaseClient) { try { await window.supabaseClient.auth.signOut(); } catch (e) { console.warn(e); } }
  window.currentUser = null;
  D.clients = []; D.cases = []; D.firms = []; D.audit = []; D.users = []; D.ticketStatus = [];
  window.B = { preview: null, overview: null, err: '', partnerId: null, statements: [], rates: null };
  $('notif-panel').style.display = 'none';
  window.closeModal();
  $('app').classList.remove('on');
  $('auth-screen').style.display = 'grid';
  $('login-email').value = '';
  $('login-pass').value = '';
};

