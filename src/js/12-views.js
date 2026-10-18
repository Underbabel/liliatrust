// ---------- views ----------
window.V = {
  dash(){
    const totalVerif = stats.cheq + stats.kyc;
    const allIncidents = sum();
    const totalIncAmt = window.mad(allIncidents.reduce((a,x)=>a+(x.mRest||0),0));
    return `<h2>Tableau de bord</h2>
    <div class="grid">
      <div class="card grad-1"><div class="mut">Total Incidents Réseau</div><div class="kpi">${allIncidents.length}</div></div>
      <div class="card grad-2"><div class="mut">Créances Impayées</div><div class="kpi" style="font-size:1.3rem">${totalIncAmt}</div></div>
      ${window.isStaff() ? `<div class="card grad-3"><div class="mut">Dossiers Juridiques & Recov.</div><div class="kpi">${D.cases.length}</div></div>` : ''}
      <div class="card grad-4"><div class="mut">Vérifications Réalisées</div><div class="kpi">${totalVerif}</div></div>
      <div id="bill-slot" style="display:contents">${window.billingCardHtml()}</div>
    </div><br>
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(280px,1fr))">
      <div class="card"><h3>Répartition par Catégorie</h3>${bars(allIncidents.reduce((acc, x) => { acc[x.cat || 'Autre'] = (acc[x.cat || 'Autre'] || 0) + 1; return acc; }, {}))}</div>
      <div class="card"><h3>Indicateur de Risque Global</h3>${bars({'Aucun incident':D.clients.filter(c=>!c.inc.length).length,'Attention':D.clients.filter(c=>c.inc.length==1).length,'Incidents déclarés':D.clients.filter(c=>c.inc.length>1).length})}</div>
      <div class="card"><h3>Incidents par Workflow</h3>${bars(window.WF.reduce((acc, s) => { acc[s.v] = allIncidents.filter(x => x.workflow === s.v).length; return acc; }, {}))}</div>
    </div><br>
    <div class="card">
      <div class="dir-head">
        <h3>📖 Annuaire des Partenaires & Déclarants Réseau</h3>
        <select id="dir-industry" aria-label="Filtrer par secteur d’activité" onchange="window.dirIndustry=this.value;window.renderDir()">${window.dirOptions()}</select>
      </div>
      <p class="mut">Contactez directement les partenaires pour plus d'informations sur un incident :</p>
      <div class="tw" id="dir-table">${window.dirTable()}</div>
    </div>`;
  },
  verif(){
    return `<h2>Vérification</h2>
    <div class="tabs">
      <button class="tab-cheque" onclick="window.tab('c')">🔍 Vérification Chèque</button>
      <button style="background:var(--sf); color:#10243a;" onclick="window.tab('k')">🏢 KYC Entreprise</button>
    </div>
    <div id="tb"></div>`;
  },
  inc(){
    return `<h2>Gestion des Incidents de Paiement</h2>
    <div class="tabs">
      <button onclick="window.renderIncList()">📋 Déclarations Réseau & Suivi</button>
      <button onclick="window.renderIncForm()">➕ Déclarer un Incident</button>
    </div>
    <div id="inc-container"></div>`;
  },
  clients(q){
    window._clientQ = q;
    const s = String(q || '').toLowerCase();
    const po = !!window._partnerOnly;
    const incOf = c => po ? c.inc.filter(window.isPartnerDeclarant) : c.inc;
    const l = D.clients.filter(c => (!s || [c.nom,c.rcCne,c.ice,c.phone1,c.email].some(v => v && String(v).toLowerCase().includes(s))) && (!po || incOf(c).length));
    return `<h2>Clients Professionnels & Entités (Vue Réseau Transparente)</h2>
    <div class="card">
      <label class="switch"><input type="checkbox" id="partner-only" ${po ? 'checked' : ''} onchange="window.setPartnerOnly(this.checked)"><span class="track"></span>Afficher uniquement les incidents déclarés par les partenaires</label>
      <div class="note">${po ? 'Filtre actif : seuls les clients et incidents déclarés par un utilisateur Partenaire sont affichés.' : 'Filtre inactif : tous les incidents du réseau sont affichés.'}</div>
    </div>
    <div class="card tw">
      <table>
        <tr><th>Nom / Raison Sociale</th><th>Type</th><th>RC/CNE</th><th>ICE</th><th>Téléphone</th><th>Incidents Globaux</th>${window.isStaff() ? '' : '<th>Ticket Juridique</th><th>Ticket Recouvrement</th>'}<th>Actions</th></tr>
        ${l.map(c => `
          <tr>
            <td><b>${esc(c.nom)}</b></td>
            <td><span class="badge ${c.typeEnt === 'entreprise' ? 'o' : 'g'}">${esc(c.typeEnt)}</span></td>
            <td>${esc(c.rcCne)}</td>
            <td>${esc(c.ice || 'N/A')}</td>
            <td>${esc(c.phone1 || 'N/A')}</td>
            <td><span class="badge ${incOf(c).length > 0 ? 'r' : 'g'}">${incOf(c).length} incident(s)${po ? ' partenaire' : ''}</span></td>
            ${window.isStaff() ? '' : `<td>${window.ticketBadge(c.id, 'Juridique')}</td><td>${window.ticketBadge(c.id, 'Recouvrement')}</td>`}
            <td><button class="sec" onclick="window.fiche('${esc(c.id)}')">Fiche Holistique</button></td>
          </tr>
        `).join('') || '<tr><td colspan="9">Aucun résultat</td></tr>'}
      </table>
    </div>
    <div id="fi"></div>`;
  },
  rapports(){ return window.reportView(); },
  Juridique(){ return window.casesView('Juridique'); },
  Recouvrement(){ return window.casesView('Recouvrement'); },
  admin(){
    if (!window.isAdmin()) return `<h2>Accès refusé</h2><p>Cette section est réservée aux administrateurs.</p>`;
    const tab = window._adminTab;
    if (tab === 'audit') return `<h2>Administration</h2>${window.adminTabsHtml()}${window.auditPanelHtml()}`;
    if (tab === 'handling') return `<h2>Administration</h2>${window.adminTabsHtml()}${window.handlingTabHtml()}`;
    if (tab === 'compliance') return `<h2>Administration</h2>${window.adminTabsHtml()}${window.complianceHtml()}`;
    return `<h2>Administration</h2>${window.adminTabsHtml()}
    <div class="card">
      <h3>Ajouter un utilisateur autorisé</h3>
      <div class="f">
        <div><label>Nom complet</label><input id="new-uname" placeholder="Nom de l'utilisateur"></div>
        <div><label>Email professionnel</label><input id="new-uemail" type="email" placeholder="utilisateur@liliatrust.com"></div>
        <div><label>Mot de passe initial (10 caractères minimum)</label><input id="new-upass" type="password" placeholder="••••••••" autocomplete="new-password"></div>
        <div><label>Téléphone</label><input id="new-uphone" placeholder="0600000000"></div>
        <div><label>Adresse</label><input id="new-uadresse" placeholder="Ville, Pays"></div>
        <div><label>Secteur d’activité (obligatoire pour PARTNER)</label><select id="new-uindustry">${window.sectorOptions('')}</select></div>
        <div><label>Rôle</label><select id="new-urole"><option>ADMIN</option><option>PARTNER</option><option>AGENT</option></select></div>
      </div><br>
      <button onclick="window.addUser()">Créer l'utilisateur</button>
    </div>
    <div class="card tw">
      <h3>Utilisateurs enregistrés (${D.users.length})</h3>
      <table><tr><th>Nom</th><th>Email</th><th>Téléphone</th><th>Rôle</th><th>Secteur</th><th>Statut</th><th>Actions</th></tr>
      ${D.users.map(u => `<tr class="${u.active ? '' : 'inactive'}">
        <td>${esc(u.name)}</td>
        <td>${esc(u.email)}</td>
        <td>${esc(u.phone || 'N/A')}</td>
        <td><span class="badge o">${esc(u.role)}</span></td>
        <td>${esc(u.industry || 'N/A')}</td>
        <td><span class="badge ${u.active ? 'g' : 'n'}">${u.active ? 'Actif' : 'Désactivé'}</span></td>
        <td>
          ${u.id !== currentUser.id ? `
            <button class="sec sm" data-id="${esc(u.id)}" onclick="window.openUserEdit(this.dataset.id)">Modifier</button>
            <button class="sec sm" data-id="${esc(u.id)}" onclick="window.openUserPwd(this.dataset.id)">Mot de passe</button>
            <button class="${u.active ? 'ko' : ''} sm" data-id="${esc(u.id)}" onclick="window.toggleUserActive(this.dataset.id)">${u.active ? 'Désactiver' : 'Réactiver'}</button>
          ` : '<span class="mut">Compte actuel</span>'}
        </td>
      </tr>`).join('')}
      </table>
    </div>`;
  }
};

