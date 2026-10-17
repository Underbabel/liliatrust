import { createClient } from 'npm:@supabase/supabase-js@2';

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

    // 1) Who is calling? Must be an active ADMIN (checked here, server-side)
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    if (!token) return reply({ success: false, error: 'Non authentifié.' });
    const { data: u, error: uErr } = await admin.auth.getUser(token);
    if (uErr || !u?.user) return reply({ success: false, error: 'Session invalide. Reconnectez-vous.' });
    const { data: caller } = await admin.from('profiles').select('role, active').eq('id', u.user.id).maybeSingle();
    if (!caller || caller.active !== true || String(caller.role).toUpperCase() !== 'ADMIN') {
      return reply({ success: false, error: 'Action réservée aux administrateurs.' });
    }

    // 2) Validate input
    const b = await req.json().catch(() => ({}));
    const name = String(b.name || '').trim();
    const email = String(b.email || '').trim().toLowerCase();
    const password = String(b.password || '');
    const phone = String(b.phone || '').trim();
    const adresse = String(b.adresse || '').trim();
    const role = String(b.role || '').toUpperCase();
    const industry = String(b.industry || '').trim();

    if (!name || !email || !password) return reply({ success: false, error: 'Nom, email et mot de passe sont obligatoires.' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply({ success: false, error: 'Email invalide.' });
    if (password.length < 10) return reply({ success: false, error: 'Le mot de passe doit contenir au moins 10 caractères.' });
    if (!['ADMIN', 'PARTNER', 'AGENT'].includes(role)) return reply({ success: false, error: 'Rôle invalide.' });
    if (role === 'PARTNER' && !industry) return reply({ success: false, error: 'Le secteur d’activité est obligatoire pour un partenaire.' });

    // 3) Create the login, then its profile (profiles.id must equal auth.users.id)
    const { data: created, error: cErr } = await admin.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: { name },
    });
    if (cErr || !created?.user) {
      return reply({ success: false, error: cErr?.message || 'Création du compte impossible.' });
    }
    const { error: pErr } = await admin.from('profiles').upsert({
      id: created.user.id, email, name,
      phone: phone || null, adresse: adresse || null,
      role, industry: industry || null, active: true,
    }, { onConflict: 'id' });
    if (pErr) {
      await admin.auth.admin.deleteUser(created.user.id);   // no half-created account
      return reply({ success: false, error: 'Profil non créé : ' + pErr.message });
    }
    return reply({ success: true, id: created.user.id });
  } catch (e) {
    return reply({ success: false, error: 'Erreur serveur : ' + (e instanceof Error ? e.message : String(e)) });
  }
});
