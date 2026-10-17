// ---------- reassign a ticket to another agent (ADMIN) ----------
window.reassignCardHtml = function(kind, cases) {
  const L = window.CASE_LABEL[kind];
  const taken = cases.filter(c => c.firmId && !window.FINAL_TICKET.includes(c.s));
  const agents = D.users.filter(u => u.role === 'AGENT' && u.active);
  return `<details ${window.ccAttr('reassign-' + kind)}>
    <summary><h3>Réattribuer un dossier à un autre agent</h3></summary>
    <p class="note">Utile quand l’agent qui a pris le dossier en charge est absent : le nouvel agent en devient le responsable (statut et suivi des incidents).</p>
    ${taken.length && agents.length ? `<div class="f">
      <div><label>Dossier pris en charge</label><select id="ra-case-${kind}">${taken.map(c => `<option value="${esc(c.id)}">${esc(c.n)} · ${esc(c.c)} — ${esc(c.assignedByName || 'responsable inconnu')}</option>`).join('')}</select></div>
      <div><label>Nouvel agent</label><select id="ra-agent-${kind}">${agents.map(a => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')}</select></div>
    </div><br><button onclick="window.reassignCase('${kind}', this)">Réattribuer</button>`
    : `<p class="mut">${agents.length ? `Aucun dossier ${esc(L.firm)} pris en charge à réattribuer.` : 'Aucun agent actif.'}</p>`}
  </details>`;
};
window.reassignCase = async function(kind, btn) {
  const cid = $('ra-case-' + kind).value, aid = $('ra-agent-' + kind).value;
  if (!cid || !aid) return;
  const cs = D.cases.find(x => x.id === cid), ag = D.users.find(u => u.id === aid);
  if (!confirm('Confier le dossier ' + (cs ? cs.n : '') + ' à ' + (ag ? ag.name : 'cet agent') + ' ?')) return;
  if (btn) btn.disabled = true;
  const { error } = await window.supabaseClient.rpc('reassign_case', { p_case: cid, p_agent: aid });
  if (btn) btn.disabled = false;
  if (error) { window.toast('Réattribution refusée : ' + error.message, 7000); return; }
  window.toast('Dossier réattribué.');
  await window.loadData(); window.go(kind);
};

