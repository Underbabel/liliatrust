import { createClient } from 'npm:@supabase/supabase-js@2';

// Admin-only: edit a user's profile / role, disable or reactivate the account, reset the password.
// Body: { userId, name?, phone?, adresse?, industry?, role?, active?, password? }
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
// Always HTTP 200 so the app can display { success:false, error } messages
const reply = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const admin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      { auth: { persistSession: false } },
    );

    // 1) The caller must be an active ADMIN (checked here, server-side)
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    if (!token) return reply({ success: false, error: 'Non authentifié.' });
    const { data: u, error: uErr } = await admin.auth.getUser(token);
    if (uErr || !u?.user) return reply({ success: false, error: 'Session invalide. Reconnectez-vous.' });
    const callerId = u.user.id;
    const { data: caller } = await admin.from('profiles').select('name, email, role, active').eq('id', callerId).maybeSingle();
    if (!caller || caller.active !== true || String(caller.role).toUpperCase() !== 'ADMIN') {
      return reply({ success: false, error: 'Action réservée aux administrateurs.' });
    }

    // 2) The target user
    const b = await req.json().catch(() => ({}));
    const userId = String(b.userId || '');
    if (!userId) return reply({ success: false, error: 'Utilisateur manquant.' });
    const { data: target } = await admin.from('profiles')
      .select('id, name, email, role, active, industry').eq('id', userId).maybeSingle();
    if (!target) return reply({ success: false, error: 'Utilisateur introuvable.' });

    const curRole = String(target.role || '').toUpperCase();
    const patch: Record<string, unknown> = {};
    const changes: string[] = [];

    if (typeof b.name === 'string' && b.name.trim() && b.name.trim() !== target.name) {
      patch.name = b.name.trim(); changes.push('nom modifié');
    }
    if (typeof b.phone === 'string') { patch.phone = b.phone.trim() || null; }
    if (typeof b.adresse === 'string') { patch.adresse = b.adresse.trim() || null; }
    if (typeof b.industry === 'string') { patch.industry = b.industry.trim() || null; }

    let newRole = curRole;
    if (b.role !== undefined && b.role !== null && b.role !== '') {
      newRole = String(b.role).toUpperCase();
      if (!['ADMIN', 'PARTNER', 'AGENT'].includes(newRole)) return reply({ success: false, error: 'Rôle invalide.' });
      if (newRole !== curRole) { patch.role = newRole; changes.push(`rôle ${curRole} → ${newRole}`); }
    }

    let newActive: boolean = target.active === true;
    if (typeof b.active === 'boolean' && b.active !== newActive) {
      newActive = b.active; patch.active = newActive; changes.push(newActive ? 'compte réactivé' : 'compte désactivé');
    }

    // 3) Safety rules
    if (userId === callerId && (newRole !== curRole || newActive === false)) {
      return reply({ success: false, error: 'Vous ne pouvez pas modifier votre propre rôle ni désactiver votre propre compte.' });
    }
    const wasActiveAdmin = curRole === 'ADMIN' && target.active === true;
    const willBeActiveAdmin = newRole === 'ADMIN' && newActive === true;
    if (wasActiveAdmin && !willBeActiveAdmin) {
      const { count } = await admin.from('profiles').select('id', { count: 'exact', head: true })
        .eq('active', true).ilike('role', 'admin').neq('id', userId);
      if (!count) return reply({ success: false, error: 'Impossible : il doit rester au moins un administrateur actif.' });
    }
    const finalIndustry = ('industry' in patch ? String(patch.industry || '') : String(target.industry || '')).trim();
    if (newRole === 'PARTNER' && !finalIndustry) {
      return reply({ success: false, error: 'Le secteur d’activité est obligatoire pour un partenaire.' });
    }
    const password = typeof b.password === 'string' ? b.password : '';
    if (password && password.length < 10) {
      return reply({ success: false, error: 'Le mot de passe doit contenir au moins 10 caractères.' });
    }
    if (password) changes.push('mot de passe réinitialisé');

    // 4) Apply. Reactivation: unblock the login first; disabling: cut data access first, then block the login.
    if (patch.active === true) {
      const { error: e } = await admin.auth.admin.updateUserById(userId, { ban_duration: 'none' });
      if (e) return reply({ success: false, error: 'Déblocage du compte impossible : ' + e.message });
    }
    if (Object.keys(patch).length) {
      const { error: pErr } = await admin.from('profiles').update(patch).eq('id', userId);
      if (pErr) return reply({ success: false, error: 'Mise à jour du profil impossible : ' + pErr.message });
    }
    if (patch.active === false) {
      const { error: e } = await admin.auth.admin.updateUserById(userId, { ban_duration: '876000h' });
      if (e) return reply({ success: false, error: 'Profil désactivé, mais blocage de la connexion impossible : ' + e.message });
    }
    if (password) {
      const { error: e } = await admin.auth.admin.updateUserById(userId, { password });
      if (e) return reply({ success: false, error: 'Profil mis à jour, mais le mot de passe n’a pas pu être changé : ' + e.message });
    }

    // 5) Audit journal (written server-side, stamped with the caller)
    if (changes.length || Object.keys(patch).length) {
      await admin.from('audit_log').insert({
        user_id: callerId, user_name: caller.name || caller.email, user_role: 'ADMIN',
        action: `Utilisateur ${target.email} : ${changes.length ? changes.join(', ') : 'profil modifié'}`.slice(0, 500),
      });
    }
    return reply({ success: true });
  } catch (e) {
    return reply({ success: false, error: 'Erreur serveur : ' + (e instanceof Error ? e.message : String(e)) });
  }
});
