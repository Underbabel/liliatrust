import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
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

    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    if (!token) return reply({ success: false, error: 'Non authentifié.' });
    const { data: u, error: uErr } = await admin.auth.getUser(token);
    if (uErr || !u?.user) return reply({ success: false, error: 'Session invalide. Reconnectez-vous.' });
    const { data: caller } = await admin.from('profiles').select('role, active').eq('id', u.user.id).maybeSingle();
    if (!caller || caller.active !== true || String(caller.role).toUpperCase() !== 'ADMIN') {
      return reply({ success: false, error: 'Action réservée aux administrateurs.' });
    }

    const b = await req.json().catch(() => ({}));
    const userId = String(b.userId || '');
    if (!userId) return reply({ success: false, error: 'Utilisateur manquant.' });
    if (userId === u.user.id) return reply({ success: false, error: 'Vous ne pouvez pas désactiver votre propre compte.' });

    const { error: pErr } = await admin.from('profiles').update({ active: false }).eq('id', userId);
    if (pErr) return reply({ success: false, error: 'Désactivation impossible : ' + pErr.message });

    // Also block the login itself (about 100 years)
    const { error: bErr } = await admin.auth.admin.updateUserById(userId, { ban_duration: '876000h' });
    if (bErr) return reply({ success: false, error: 'Profil désactivé, mais blocage du compte impossible : ' + bErr.message });

    return reply({ success: true });
  } catch (e) {
    return reply({ success: false, error: 'Erreur serveur : ' + (e instanceof Error ? e.message : String(e)) });
  }
});
