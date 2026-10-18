// ---------- advanced search on incidents ----------
window._F = { q: '', wf: '', cat: '', partner: '', firm: '', min: '', max: '', from: '', to: '' };
window.incDate = i => String(i.d || i.createdAt || '').slice(0, 10);
window.firmIdsOfClient = cid => D.cases.filter(c => c.clientId === cid && c.firmId).map(c => c.firmId);
window.incFiltered = function() {
  const f = window._F, q = f.q.trim().toLowerCase();
  const min = f.min === '' ? null : Number(f.min), max = f.max === '' ? null : Number(f.max);
  return sum().filter(i => {
    if (f.wf && i.workflow !== f.wf) return false;
    if (f.cat && i.cat !== f.cat) return false;
    if (f.partner && i.declarantId !== f.partner) return false;
    if (min != null && !(i.mRest >= min)) return false;
    if (max != null && !(i.mRest <= max)) return false;
    const d = window.incDate(i);
    if (f.from && d < f.from) return false;
    if (f.to && d > f.to) return false;
    if (f.firm && !window.firmIdsOfClient(i.clientId).includes(f.firm)) return false;
    if (q && ![i.id, i.clientNom, i.type, i.cat, i.ref, i.declarantName].some(v => v && String(v).toLowerCase().includes(q))) return false;
    return true;
  }).sort(window.incNewestFirst);
};
// newest first: incident date, then creation time, then reference (all descending)
window.incNewestFirst = (a, b) => {
  const da = window.incDate(a), db = window.incDate(b);
  if (da !== db) return da < db ? 1 : -1;
  const ca = String(a.createdAt || ''), cb = String(b.createdAt || '');
  if (ca !== cb) return ca < cb ? 1 : -1;
  return String(b.id || '').localeCompare(String(a.id || ''));
};
window.incFilterActive = () => Object.values(window._F).some(v => v !== '');
window.renderIncList = function() {
  const container = $('inc-container');
  if (!container) return;
  const f = window._F, all = sum();
  const cats = [...new Set(all.map(i => i.cat).filter(Boolean))].sort();
  const partners = [...new Map(all.filter(i => i.declarantId).map(i => [i.declarantId, i.declarantName || i.declarantEmail || 'Partenaire'])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const firms = window.isStaff() ? D.firms : [];
  const opt = (v, t, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(t)}</option>`;
  container.innerHTML = `
    <div class="card">
      <h3>🔎 Recherche et filtres</h3>
      <div class="f" id="inc-filters">
        <div><label>Texte (réf., client, type…)</label><input id="if-q" value="${esc(f.q)}" placeholder="Rechercher…" oninput="window.setIncFilter()"></div>
        <div><label>Statut (workflow)</label><select id="if-wf" onchange="window.setIncFilter()"><option value="">Tous</option>${window.WF.map(s => opt(s.v, s.v, f.wf)).join('')}</select></div>
        <div><label>Catégorie</label><select id="if-cat" onchange="window.setIncFilter()"><option value="">Toutes</option>${cats.map(c => opt(c, c, f.cat)).join('')}</select></div>
        <div><label>Partenaire déclarant</label><select id="if-partner" onchange="window.setIncFilter()"><option value="">Tous</option>${partners.map(p => opt(p[0], p[1], f.partner)).join('')}</select></div>
        ${window.isStaff() ? `<div><label>Société (cabinet / recouvrement)</label><select id="if-firm" onchange="window.setIncFilter()"><option value="">Toutes</option>${firms.map(x => opt(x.id, x.name + ' (' + x.kind + ')', f.firm)).join('')}</select></div>` : ''}
        <div><label>Montant restant min. (MAD)</label><input id="if-min" type="number" min="0" value="${esc(f.min)}" oninput="window.setIncFilter()"></div>
        <div><label>Montant restant max. (MAD)</label><input id="if-max" type="number" min="0" value="${esc(f.max)}" oninput="window.setIncFilter()"></div>
        <div><label>Date de l’incident : du</label><input id="if-from" type="date" value="${esc(f.from)}" onchange="window.setIncFilter()"></div>
        <div><label>au</label><input id="if-to" type="date" value="${esc(f.to)}" onchange="window.setIncFilter()"></div>
      </div><br>
      <button class="sec" onclick="window.resetIncFilter()">Réinitialiser</button>
      <button class="sec" onclick="window.exportIncidents(this)">⬇ Exporter en Excel</button>
    </div>
    <div id="inc-table"></div>`;
  window.renderIncTable();
};
window.renderIncTable = function() {
  const box = $('inc-table');
  if (!box) return;
  const all = sum(), shown = window.incFiltered();
  const tot = shown.reduce((a, i) => a + i.mRest, 0);
  const prev = box.querySelector('details.cc'); if (prev) window.ccSave(prev);
  box.innerHTML = `
    <details ${window.ccAttr('incglobal')}>
    <summary><h3>Déclarations Réseau Globales (${shown.length}${shown.length !== all.length ? ' / ' + all.length : ''})</h3></summary>
    <p class="note" style="margin:0 0 8px">Montant restant cumulé : <b>${window.mad(tot)}</b></p>
    <div class="tw"><table>
      <tr><th>Réf Incident</th><th>Client</th><th>Catégorie / Type</th><th>Date</th><th>Montant Restant</th><th>Déclarant (Partenaire)</th><th>Workflow</th></tr>
      ${shown.map(inc => `
        <tr>
          <td><a href="javascript:void(0)" class="lnk" data-id="${esc(inc.uid)}" title="Ouvrir l’incident" onclick="window.viewIncidentDetail(this.dataset.id)"><b>${esc(inc.id)}</b></a></td>
          <td><a href="javascript:void(0)" class="lnk" data-id="${esc(inc.clientId)}" title="Ouvrir la fiche client" onclick="window.openClientFiche(this.dataset.id)">${esc(inc.clientNom || 'Client')}</a></td>
          <td><small>${esc(inc.cat)}</small><br><b>${esc(inc.type)}</b></td>
          <td>${esc(window.incDate(inc))}</td>
          <td>${window.mad(inc.mRest)}</td>
          <td>${window.partnerLink(inc.declarantName, inc.declarantEmail)}</td>
          <td>${window.wfBadge(inc.workflow)}</td>
        </tr>
      `).join('') || `<tr><td colspan="7">${all.length ? 'Aucun incident ne correspond aux filtres.' : 'Aucun incident déclaré.'}</td></tr>`}
    </table></div>
    </details>`;
};
window.setIncFilter = function() {
  const g = id => ($(id) ? $(id).value : '');
  window._F = { q: g('if-q'), wf: g('if-wf'), cat: g('if-cat'), partner: g('if-partner'), firm: g('if-firm'), min: g('if-min'), max: g('if-max'), from: g('if-from'), to: g('if-to') };
  window.renderIncTable();
};
window.setWfFilter = function(v) { window._F.wf = v; window.renderIncList(); };
window.resetIncFilter = function() { window._F = { q: '', wf: '', cat: '', partner: '', firm: '', min: '', max: '', from: '', to: '' }; window.renderIncList(); };
window.exportIncidents = async function(btn) {
  const rows = window.incFiltered();
  if (!rows.length) { window.toast('Aucun incident à exporter.'); return; }
  const staff = window.isStaff();
  const tk = (cid, kind) => {
    if (staff) { const cs = D.cases.find(x => x.clientId === cid && x.k === kind); return cs ? [cs.n + ' (' + cs.s + ')', cs.firm ? cs.firm.name : ''] : ['', '']; }
    const t = window.ticketStatusOf(cid, kind); return [t ? t.n + ' (' + t.status + ')' : '', ''];
  };
  const head = ['Réf', 'Client', 'Catégorie', 'Type', 'Date', 'Montant total (MAD)', 'Payé (MAD)', 'Restant (MAD)', 'Retard (jours)', 'Workflow', 'Partenaire déclarant', 'Origine', 'Ticket juridique']
    .concat(staff ? ['Cabinet juridique'] : []).concat(['Ticket recouvrement']).concat(staff ? ['Société de recouvrement'] : []);
  const data = rows.map(i => {
    const j = tk(i.clientId, 'Juridique'), r = tk(i.clientId, 'Recouvrement');
    return [i.id, i.clientNom, i.cat, i.type, window.incDate(i), i.mTot, i.mPaye, i.mRest, i.retard, i.workflow, i.declarantName || i.declarantEmail || '', i.origin === 'verification' ? 'Vérification' : 'Déclaration', j[0]]
      .concat(staff ? [j[1]] : []).concat([r[0]]).concat(staff ? [r[1]] : []);
  });
  if (btn) btn.disabled = true;
  await window.exportRows('incidents-' + window.todayStamp(), 'Incidents', head, data);
  window.log('Export Excel des incidents (' + rows.length + ' lignes)');
  if (btn) btn.disabled = false;
};

