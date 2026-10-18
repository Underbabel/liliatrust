// ---------- data layer ----------
window.mapClientRow = function(c) {
  const byDate = (a, b) => new Date(a) - new Date(b);
  const incs = (c.incidents || []).slice().sort((a, b) => byDate(a.created_at, b.created_at));
  return {
    id: c.id, nom: c.nom, typeEnt: c.type_ent, rcCne: c.rc_cne, ice: c.ice || '', ifFiscal: c.if_fiscal || '',
    phone1: c.phone1 || '', phone2: c.phone2 || '', email: c.email || '', adresse: c.adresse || '', rib: c.rib || '',
    anonymizedAt: c.anonymized_at || null,
    inc: incs.map(i => ({
      createdAt: i.created_at || '', uid: i.id, id: i.ref, clientId: c.id, clientNom: c.nom, cat: i.cat, type: i.type,
      mTot: Number(i.m_tot) || 0, mPaye: Number(i.m_paye) || 0, mRest: Number(i.m_rest) || 0,
      retard: i.retard || 0, ref: i.ref_piece || 'N/A', desc: i.description || '',
      d: i.incident_date || '', workflow: i.workflow,
      hist: (i.incident_history || []).slice().sort((a, b) => byDate(a.changed_at, b.changed_at))
        .map(h => ({ h: window.fmtDt(h.changed_at), u: h.user_name || 'Système', from: h.from_wf || undefined, to: h.to_wf })),
      payments: (i.incident_payments || []).slice().sort((a, b) => byDate(a.created_at, b.created_at))
        .map(p => ({ amount: Number(p.amount) || 0, note: p.note || '', u: p.user_name || 'Système', h: window.fmtDt(p.created_at) })),
      decls: (i.payment_declarations || []).slice().sort((a, b) => byDate(a.created_at, b.created_at))
        .map(d => ({ id: d.id, amount: Number(d.amount) || 0, paidOn: d.paid_on || '', note: d.note || '', status: d.status, by: d.declared_by || null, byName: d.declared_by_name || '', h: window.fmtDt(d.created_at), reviewer: d.reviewed_by_name || '' })),
      files: (i.incident_files || []).slice().sort((a, b) => byDate(a.created_at, b.created_at))
        .map(f => ({ id: f.id, path: f.path, name: f.name, by: f.uploaded_by || null, size: Number(f.size) || 0, u: f.uploaded_by_name || '', h: window.fmtDt(f.created_at) })),
      origin: i.origin || 'declaration', declarantId: i.declarant_id || null, declarantName: i.declarant_name || '', declarantEmail: i.declarant_email || ''
    }))
  };
};
window.mapCaseRow = r => ({
  id: r.id, n: r.n, k: r.kind, clientId: r.client_id, c: r.clients?.nom || '',
  m: Number(r.montant) || 0, s: r.status, initiatorId: r.initiator_id,
  initiator: (r.initiator_name || 'Système') + (r.initiator_role ? ' (' + r.initiator_role + ')' : ''),
  firmId: r.firm_id || null, firm: r.firms || null, assignedById: r.assigned_by || null, assignedByName: r.assigned_by_name || '', assignedByRole: r.assigned_by_role || '', createdAt: r.created_at || '',
  urgency: r.urgency || 'Normale', slaHours: Number(r.sla_hours) || 48, firstAssignedAt: r.first_assigned_at || null,
  slaRemindedAt: r.sla_reminded_at || null, ownerId: r.owner_id || null, ownerName: r.owner_name || ''
});
window.mapFirmRow = f => ({
  id: f.id, kind: f.kind, name: f.name, phone1: f.phone1 || '', phone2: f.phone2 || '',
  email: f.email || '', adresse: f.adresse || '', active: f.active === true, createdByName: f.created_by_name || ''
});

window.loadData = async function() {
  if (!window.supabaseClient || !window.currentUser) return false;
  try {
    const c = window.supabaseClient;
    const [cl, cs, fr] = await Promise.all([
      c.from('clients').select('*, incidents(*, incident_history(*), incident_payments(*), payment_declarations(*), incident_files(*))').order('created_at', { ascending: true }),
      c.from('cases').select('*, clients(nom), firms(id,name,phone1,phone2,email,adresse)').order('created_at', { ascending: true }),
      c.from('firms').select('*').order('name', { ascending: true })
    ]);
    if (cl.error) throw cl.error;
    if (cs.error) throw cs.error;
    if (fr.error) throw fr.error;
    D.clients = (cl.data || []).map(window.mapClientRow);
    D.cases = (cs.data || []).map(window.mapCaseRow);
    D.firms = (fr.data || []).map(window.mapFirmRow);
    // A PARTNER cannot read the tickets table: he gets number + status only, through a read-only function
    D.ticketStatus = [];
    // v18: SLA rules and automatic-assignment settings (team only; absent until the v18 SQL is run)
    D.slaRules = []; D.handling = null;
    if (window.currentUser.role !== 'PARTNER') {
      const [ru, hs] = await Promise.all([c.from('case_sla_rules').select('*'), c.from('case_handling_settings').select('*').limit(1)]);
      if (ru.error || hs.error) console.warn('Ticket handling settings unavailable:', (ru.error || hs.error).message);
      else { D.slaRules = ru.data || []; D.handling = (hs.data || [])[0] || null; }
    }
    if (window.currentUser.role === 'PARTNER') {
      const ts = await c.rpc('ticket_statuses');
      if (ts.error) console.warn('Ticket statuses unavailable:', ts.error.message); else D.ticketStatus = ts.data || [];
    }
    return true;
  } catch (err) {
    console.error('Data load failed:', err);
    window.toast('Chargement des données impossible : ' + (err.message || 'vérifiez les tables et les règles RLS'), 7000);
    return false;
  }
};

window.refreshData = async function() {
  if (!window.currentUser) return;
  const ok = await window.loadData();
  window.runSla();
  window.loadNotifications();
  window.loadBilling();
  const a = document.querySelector('nav a.on');
  if (ok && a) window.go(a.dataset.p);
  if (ok) window.toast('Données actualisées.');
};

// User directory. ADMIN sees disabled users too (to reactivate them).
window.loadDirectoryUsers = async function() {
  if (!window.supabaseClient || !window.currentUser) return;
  try {
    let q = window.supabaseClient.from('profiles').select('*').order('name', { ascending: true });
    if (!window.isAdmin()) q = q.eq('active', true);
    const { data, error } = await q;
    if (error) throw error;
    D.users = (data || []).map(u => ({
      id: u.id, email: u.email, name: u.name || u.email, phone: u.phone || '',
      adresse: u.adresse || '', role: String(u.role || 'AGENT').toUpperCase(),
      industry: u.industry || '', active: u.active === true,
      website: u.website || '', description: u.description || '', contactEmail: u.contact_email || '', logo: u.logo_data || '', consentVersion: Number(u.consent_version) || 0
    }));
    const activeLink = document.querySelector('nav a.on');
    if (activeLink && (activeLink.dataset.p === 'dash' || activeLink.dataset.p === 'admin')) window.go(activeLink.dataset.p);
  } catch (err) {
    console.error('Directory load failed:', err);
    window.toast('Annuaire indisponible : vérifiez la table profiles et ses règles RLS.');
  }
};

// Returns { id, ref } of the new incident, or null on failure.
window.insertIncident = async function(client, inc) {
  const { data, error } = await window.supabaseClient.from('incidents').insert({
    client_id: client.id, cat: inc.cat, type: inc.type,
    m_tot: inc.mTot || 0, m_paye: inc.mPaye || 0, retard: inc.retard || 0,
    ref_piece: inc.ref || null, description: inc.desc || null,
    incident_date: inc.d || null, echeance: inc.ech || null,
    workflow: inc.workflow || 'Soumis', origin: inc.origin || 'declaration'
  }).select('id, ref').single();
  if (error || !data) {
    console.error('Incident insert failed:', error);
    window.toast('Déclaration refusée : ' + (error?.message || 'erreur inconnue'), 7000);
    return null;
  }
  await window.loadData();
  return { id: data.id, ref: data.ref };
};

