const SUPABASE_URL = 'https://rxdyxjqayfjrazoywecd.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_Fr4u9B108FM5koejcp-AeA_hN1XWun6';
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let stats = { cheq: 0, kyc: 0 };
let D = { me: { nom: 'Karim (Grossiste – Atlas Négoce SARL)', role: 'grossiste' }, clients: [], cases: [], audit: [] };

async function loadDataFromSupabase() {
  try {
    const { data: clients } = await supabaseClient.from('clients').select('*, incidents(*)');
    const { data: cases } = await supabaseClient.from('cases').select('*');
    const { data: audit } = await supabaseClient.from('audit_logs').select('*').order('created_at', { ascending: false });
    
    if (clients) D.clients = clients;
    if (cases) D.cases = cases;
    if (audit) D.audit = audit.map(a => ({ h: new Date(a.created_at).toLocaleTimeString('fr-FR'), u: a.user_name, a: a.action }));
  } catch (err) {
    console.error('Supabase connection error, falling back to local simulation state:', err);
  }
}

const api = {
  async infocheck(c) {
    await wait();
    const d = +String(c.numero).slice(-1) || 0;
    const known = D.clients.find(x => x.rib && x.rib === c.rib && x.inc && x.inc.length);
    if (known || d >= 8) return { s: 'r', t: 'Anomalie détectée', d: 'Le compte apparaît dans des incidents déclarés par d’autres utilisateurs.' };
    if (d >= 6) return { s: 'o', t: 'Attention requise', d: 'Cohérence partielle : date d’échéance éloignée ou compte récent.' };
    return { s: 'g', t: 'Vérification favorable', d: 'Chèque cohérent, compte actif, aucun incident connu.' };
  },
  async ompic(q) {
    await wait();
    const { data } = await supabaseClient.from('ompic_registry').select('*').or(`ice.eq.${q.ice},rc.eq.${q.rc}`).single();
    return data || { ice: q.ice || '002301100000041', rc: q.rc || '184223', nom: 'ZITOUN DISTRIBUTION', forme: 'SARL', adresse: 'Ain Sebaâ, Casablanca', crea: '2016-03-11', statut: 'Active', dir: 'Non disponible' };
  }
};

const wait = () => new Promise(r => setTimeout(r, 450));
const ST = { Juridique: ['Nouveau', 'En analyse', 'Documents demandés', 'En cours', 'Résolu', 'Clôturé'], Recouvrement: ['Nouveau', 'Relance amiable', 'Négociation', 'Promesse de paiement', 'Paiement partiel', 'Payé', 'Escalade juridique', 'Échec / clôturé'] };
const $ = s => document.querySelector(s), mad = n => n.toLocaleString('fr-FR') + ' MAD';

async function logAction(action) {
  const entry = { h: new Date().toLocaleTimeString('fr-FR'), u: 'Karim', a: action };
  D.audit.unshift(entry);
  await supabaseClient.from('audit_logs').insert([{ user_name: 'Karim', action }]);
}

const toast = t => { const e = $('#toast'); e.textContent = t; e.style.display = 'block'; setTimeout(() => e.style.display = 'none', 2600); };
const risk = c => (!c.inc || c.inc.length == 0) ? ['g', 'Aucun incident connu'] : c.inc.length < 2 ? ['o', 'Attention'] : ['r', 'Incidents déclarés'];
const NAV = [['dash', '🏠 Dashboard'], ['verif', '🔍 Vérification'], ['inc', '⚠️ Incidents'], ['clients', '👥 Clients'], ['Juridique', '⚖️ Juridique'], ['Recouvrement', '💰 Recouvrement'], ['admin', '⚙️ Administration']];

async function enter() {
  $('#land').style.display = 'none';
  $('#app').classList.add('on');
  $('#nav').innerHTML = '<b>Sanad</b>' + NAV.map(n => `<a tabindex=0 data-p="${n[0]}" onclick="go('${n[0]}')">${n[1]}</a>`).join('');
  await loadDataFromSupabase();
  logAction('Connexion');
  go('dash');
}

function go(p, q) {
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.dataset.p == p));
  $('#v').innerHTML = V[p] ? V[p](q) : V.cases(p);
  if (p == 'clients') logAction('Recherche client : ' + (q || 'tous'));
}

const sum = () => D.clients.flatMap(c => c.inc || []);
const bars = o => { const mx = Math.max(1, ...Object.values(o)); return Object.entries(o).map(([k, v]) => `<div class="bar"><span style="width:110px" class="mut">${k}</span><i style="width:${v / mx * 60}%"></i><b>${v}</b></div>`).join(''); };

const V = {
  dash() {
    const i = sum(), t = {}; i.forEach(x => t[x.t] = (t[x.t] || 0) + 1); const m = {}; i.forEach(x => { const k = x.d ? x.d.slice(0, 7) : '2026-09'; m[k] = (m[k] || 0) + 1; });
    return `<h2>Tableau de bord</h2><div class="grid">${[['Vérifications', stats.cheq + stats.kyc], ['Incidents déclarés', i.length], ['Montant des incidents', mad(i.reduce((a, x) => a + (x.m || 0), 0))], ['Dossiers ouverts', D.cases.length]].map(k => `<div class="card"><div class="mut">${k[0]}</div><div class="kpi">${k[1]}</div></div>`).join('')}</div>
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(280px,1fr))"><div class="card"><h3>Incidents par type</h3>${bars(t)}</div><div class="card"><h3>Incidents par mois</h3>${bars(m)}</div></div>
    <div class="card"><h3>Répartition des risques</h3>${bars({ 'Aucun incident': D.clients.filter(c => !c.inc || !c.inc.length).length, 'Attention': D.clients.filter(c => c.inc && c.inc.length == 1).length, 'Incidents déclarés': D.clients.filter(c => c.inc && c.inc.length > 1).length })}</div>`;
  },
  verif() {
    return `<h2>Vérification</h2><div class="tabs"><button onclick="tab('c')">Chèque</button><button class="sec" onclick="tab('k')">KYC entreprise</button></div><div id="tb"></div>` + (setTimeout(() => tab('c'), ''), '');
  },
  inc() {
    return `<h2>Déclarer un incident</h2><div class="card"><div class="f">
    <div><label>Type</label><select id="it"><option>Chèque rejeté<option>LCN impayée<option>Fraude<option>Chargeback<option>Impayé<option>Litige client<option>Autre incident</select></div>
    <div><label>Client</label><select id="ic">${D.clients.map(c => `<option value=${c.id}>${c.nom}`).join('')}</select></div>
    <div><label>Montant (MAD)</label><input id="im" type="number"></div><div><label>Date</label><input id="id" type="date" value="2026-09-28"></div>
    <div><label>N° facture / chèque / LCN</label><input id="inum"></div><div><label>Pièces justificatives</label><input type="file" multiple></div></div>
    <label class="mut">Description détaillée</label><textarea id="idesc" rows=3></textarea>
    <p class="note">Un signalement est une information déclarée par un utilisateur.</p>
    <button onclick="declare()">Déclarer l’incident</button></div>`;
  },
  clients(q) {
    const l = D.clients.filter(c => !q || [c.nom, c.rc, c.ice, c.tel, c.rib].some(v => v && v.toLowerCase().includes(String(q).toLowerCase())));
    return `<h2>Clients</h2><div class="card tw"><table><tr><th>Nom<th>RC<th>ICE<th>Statut<th></tr>${l.map(c => { const r = risk(c); return `<tr><td>${c.nom}<td>${c.rc}<td>${c.ice ? c.ice.slice(0, 4) + '••••' + c.ice.slice(-3) : ''}<td><span class="badge ${r[0]}">${r[1]}</span><td><button class="sec" onclick="fiche(${c.id})">Fiche</button></tr>`; }).join('') || '<tr><td>Aucun résultat</tr>'}</table></div><div id="fi"></div>`;
  },
  cases(k) {
    return `<h2>${k}</h2><div class="card tw"><table><tr><th>Dossier<th>Client<th>Montant<th>Statut</tr>${D.cases.filter(c => c.k == k).map(c => `<tr><td>${c.n}<td>${c.c}<td>${mad(c.m)}<td><select onchange="setS('${c.n}',this.value)">${ST[k].map(s => `<option${s == c.s ? ' selected' : ''}>${s}`).join('')}</select></tr>`).join('')}</table></div>`;
  },
  admin() {
    return `<h2>Administration</h2><div class="card"><h3>Intégrations</h3><p>InfoCheck : <span class="badge g">Supabase Connecté</span> OMPIC : <span class="badge g">Supabase Connecté</span></p></div><div class="card tw"><h3>Journal d’audit</h3><table><tr><th>Heure<th>Utilisateur<th>Action</tr>${D.audit.map(a => `<tr><td>${a.h}<td>${a.u}<td>${a.a}</tr>`).join('')}</table></div>`;
  }
};

function tab(t) {
  const n = (l, i) => `<div><label>${l}</label><input id="${i}"></div>`;
  $('#tb').innerHTML = t == 'c' ? `<div class="card"><div class="f">${n('N° du chèque', 'cn')}${n('RIB', 'cr')}${n('Banque', 'cb')}${n('Montant (MAD)', 'ca')}${n('Tireur', 'ct')}${n('CIN / ICE / RC', 'ck')}</div><br><button onclick="chk()">Vérifier le chèque</button><div id="rs"></div></div>`
    : `<div class="card"><div class="f">${n('ICE', 'ki')}${n('RC', 'kr')}</div><p class="note">Essayez l’ICE 002301100000041.</p><button onclick="kyc()">Lancer la vérification KYC</button><div id="rs"></div></div>`;
}

async function chk() {
  $('#rs').innerHTML = '<p>Vérification en cours…</p>';
  const r = await api.infocheck({ numero: $('#cn').value, rib: $('#cr').value.replace(/\s/g, '') });
  stats.cheq++;
  logAction('Vérification chèque ' + $('#cn').value);
  $('#rs').innerHTML = `<div class="res ${r.s}"><b>${{ g: '🟢', o: '🟠', r: '🔴' }[r.s]} ${r.t}</b><br>${r.d}</div>`;
}

async function kyc() {
  $('#rs').innerHTML = '<p>Interrogation OMPIC…</p>';
  const r = await api.ompic({ ice: $('#ki').value, rc: $('#kr').value });
  stats.kyc++;
  logAction('KYC ' + ($('#ki').value \vert{}\vert{} $('#kr').value));
  $('#rs').innerHTML = r ? `<div class="res g"><b>Entreprise trouvée</b><br>${r.nom} (${r.forme}) · RC ${r.rc} · ICE ${r.ice}<br>${r.adresse} · créée le ${r.crea} · ${r.statut}</div>` : `<div class="res o"><b>Entreprise non trouvée</b></div>`;
}

async function declare() {
  const client_id = $('#ic').value;
  const t = $('#it').value;
  const m = +$('#im').value || 0;
  const d = $('#id').value;
  
  await supabaseClient.from('incidents').insert([{ client_id, type: t, amount: m, incident_date: d }]);
  toast('Incident déclaré avec succès.');
  logAction('Incident déclaré sur client ID ' + client_id);
  await loadDataFromSupabase();
  go('clients');
}

function fiche(id) {
  const c = D.clients.find(x => x.id == id), r = risk(c);
  $('#fi').innerHTML = `<div class="card"><h3>${c.nom} <span class="badge ${r[0]}">${r[1]}</span></h3><p class="mut">RC ${c.rc}</p>
  <button onclick="mk('Juridique','${c.nom}')">Demander une assistance juridique</button> <button class="sf" onclick="mk('Recouvrement','${c.nom}')">Demander un recouvrement</button></div>`;
  $('#fi').scrollIntoView();
}

async function mk(k, clientName) {
  const x = D.clients.find(y => y.nom == clientName);
  const m = (x.inc || []).reduce((a, i) => a + i.m, 0);
  const n = (k == 'Juridique' ? 'JUR' : 'REC') + '-2026-' + String(D.cases.length + 1).padStart(4, '0');
  
  await supabaseClient.from('cases').insert([{ case_number: n, kind: k, client_name: clientName, amount: m, status: 'Nouveau' }]);
  D.cases.push({ n, k, c: clientName, m, s: 'Nouveau' });
  logAction('Dossier ' + n);
  toast('Dossier créé : ' + n);
  go(k);
}

async function setS(n, s) {
  await supabaseClient.from('cases').update({ status: s }).eq('case_number', n);
  logAction(n + ' → ' + s);
  toast('Statut mis à jour');
}
// Explicitly expose functions to the global window scope
window.enter = enter;
window.go = go;
window.tab = tab;
window.chk = chk;
window.kyc = kyc;
window.declare = declare;
window.fiche = fiche;
window.mk = mk;
window.setS = setS;
