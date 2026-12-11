// ---------- verification (simulated until the real APIs are connected) ----------
window.api = {
  async infocheck(c) {
    await new Promise(r => setTimeout(r, 450));
    const d = +String(c.numero || '').slice(-1) || 0;
    const known = D.clients.find(x => x.rib && x.rib === c.rib && x.inc.length);
    if (known || d >= 8) return { s: 'r', t: 'Anomalie détectée', d: known ? 'Le compte apparaît dans des incidents déclarés.' : 'Compte signalé inactif.' };
    if (d >= 6) return { s: 'o', t: 'Attention requise', d: 'Cohérence partielle.' };
    return { s: 'g', t: 'Vérification favorable', d: 'Chèque cohérent, aucun incident.' };
  },
  // Company KYC: real web search (Edge Function "kyc-search": directories + AI web search + scraping)
  async kycSearch(body) {
    if (!window.supabaseClient) throw new Error('Connexion au serveur indisponible.');
    const { data, error } = await window.supabaseClient.functions.invoke('kyc-search', { body });
    if (error) throw new Error(error.message || 'Service KYC injoignable.');
    if (!data || !data.success) throw new Error((data && data.error) || 'Réponse KYC invalide.');
    return data.check;
  }
};

window.tab = function(t){
  const tb = $('tb');
  if (!tb) return;
  if (t == 'c') {
    tb.innerHTML = `<div class="card cheque-panel">
      <h3>Vérification Chèque</h3>
      <div class="f">
        <div><label>Type d'entité *</label><select id="chk-type"><option value="entreprise">Entreprise</option><option value="individu">Individu</option></select></div>
        <div><label>Nom *</label><input id="chk-entity" placeholder="Nom de l'entité" required></div>
        <div><label>RC/CNE *</label><input id="chk-rc" placeholder="RC ou CNE" required></div>
        <div><label>ICE</label><input id="chk-ice" placeholder="ICE"></div>
        <div><label>Téléphone *</label><input id="chk-phone1" placeholder="Téléphone" required></div>
        <div><label>Adresse *</label><input id="chk-adresse" placeholder="Adresse" required></div>
        <div><label>N° chèque</label><input id="cn" placeholder="N° chèque"></div>
        <div><label>RIB</label><input id="cr" placeholder="RIB"></div>
        <div><label>Montant (MAD)</label><input id="ca" type="number" placeholder="Montant"></div>
      </div><br>
      <button onclick="window.chk()">Vérifier le chèque</button><div id="rs"></div>
    </div>`;
  } else {
    tb.innerHTML = `<div class="card" style="border-top:4px solid var(--sf)">
      <h3>KYC Entreprise (recherche web)</h3>
      <div class="f">
        <div><label>Nom *</label><input id="kyc-name" placeholder="Nom entreprise"></div>
        <div><label>RC *</label><input id="kyc-rc" placeholder="N° RC" inputmode="numeric"></div>
        <div><label>Ville</label><input id="kyc-city" placeholder="Ville du RC"></div>
        <div><label>ICE</label><input id="ki" placeholder="15 chiffres" inputmode="numeric" maxlength="20"></div>
        <div><label>Téléphone</label><input id="kyc-phone1" placeholder="Téléphone"></div>
        <div><label>Adresse</label><input id="kyc-adresse" placeholder="Adresse"></div>
      </div>
      <p class="note">* Renseignez au moins le nom ou le RC. Les petites fautes de frappe dans le nom sont tolérées.</p>
      <p class="note">Le KYC interroge les annuaires d’entreprises marocains et d’autres sources publiques, puis compare les informations site par site. Durée : 30 à 90 secondes.</p>
      <button id="kyc-run" onclick="window.kyc()">Lancer le KYC</button><div id="rs"></div>
    </div>`;
  }
};

window.chk = async function(){
  const entity = val('chk-entity'), rcCne = val('chk-rc'), phone1 = val('chk-phone1'), adresse = val('chk-adresse');
  if (!entity || !rcCne || !phone1 || !adresse) { window.toast('Remplir les champs obligatoires (*)'); return; }

  const rs = $('rs');
  if (rs) rs.innerHTML = '<p>Vérification…</p>';
  const r = await window.api.infocheck({ numero: val('cn'), rib: (val('cr') || '').replace(/\s/g, '') });
  stats.cheq++;
  window.recordUsage('CHEQUE', val('cn') || entity);

  const client = await window.ensureClient({ nom: entity, typeEnt: $('chk-type').value, rcCne, ice: val('chk-ice'), phone1, adresse });
  if (client && (r.s === 'r' || r.s === 'o')) {
    const amt = +$('ca').value || 10000;
    const created = await window.insertIncident(client, {
      cat: 'Chèques', type: r.t, mTot: amt, mPaye: 0, retard: 5, ref: val('cn'),
      d: new Date().toISOString().slice(0, 10), workflow: r.s === 'r' ? 'Confirmé' : 'En vérification', origin: 'verification'
    });
    if (created) window.toast(r.s === 'r'
      ? '⚠️ Incident réseau confirmé suite au rejet de chèque ! Réf : ' + created.ref
      : '⚠️ Incident réseau à vérifier suite à l’alerte chèque ! Réf : ' + created.ref);
  }
  if (rs) rs.innerHTML = `<div class="res ${esc(r.s)}"><b>${{g:'🟢',o:'🟠',r:'🔴'}[r.s]} ${esc(r.t)}</b><br>${esc(r.d)}</div>`;
};

// ---------- KYC Entreprise : recherche web, comparaison champ par champ ----------
window.KYC_LABELS = { name: 'Raison sociale', ice: 'ICE', rc: 'RC', legal_form: 'Forme juridique', capital: 'Capital',
  address: 'Adresse', city: 'Ville', phone: 'Téléphone', activity: 'Activité', created: 'Création', manager: 'Dirigeant', status: 'Statut légal' };
window.KYC_VERDICT = {
  exists:            { c: 'ok',   i: '✔', t: 'Entreprise existante' },
  probable:          { c: 'warn', i: '●', t: 'Existence probable (une seule source)' },
  not_found:         { c: 'warn', i: '?', t: 'Non confirmée par les sources publiques' },
  identity_conflict: { c: 'ko',   i: '✘', t: 'ICE attribué à une autre entreprise' }
};
window.kycTick = function(f) {
  if (f.status === 'ok')     return '<span class="kyc-tick ok" title="' + f.agree + ' / ' + (f.agree + f.disagree) + '">✔ Concordant</span>';
  if (f.status === 'ko')     return '<span class="kyc-tick ko" title="' + f.agree + ' / ' + (f.agree + f.disagree) + '">✘ ' + (f.input ? 'Différent' : 'Divergent') + '</span>';
  if (f.status === 'single') return '<span class="kyc-tick one">● 1 source</span>';
  return '<span class="kyc-tick none">— Non trouvé</span>';
};
// check = public result of the Edge Function (no website names, only counts and values)
window.renderKyc = function(check) {
  const v = window.KYC_VERDICT[check.verdict] || window.KYC_VERDICT.not_found;
  const rows = (check.fields || []).filter(f => f.input || f.status !== 'none').map(f => {
    const shown = f.status === 'ko' && f.values && f.values.length > 1
      ? f.values.map(x => esc(x.value) + ' <small class="mut">(' + x.count + ')</small>').join('<br>')
      : esc(f.value || '—');
    return `<tr class="kyc-row ${esc(f.status)}"><td><b>${esc(window.KYC_LABELS[f.key] || f.key)}</b></td>
      <td>${f.input ? esc(f.input) : '<span class="mut">—</span>'}</td><td>${shown}</td><td>${window.kycTick(f)}</td></tr>`;
  }).join('');
  const when = check.created_at ? new Date(check.created_at).toLocaleString('fr-FR') : '';
  return `<div class="kyc-res ${v.c}">
      <div class="kyc-head"><span class="kyc-big">${v.i}</span><div><b>${esc(v.t)}</b><br>
        <small>${check.verdict === 'identity_conflict'
          ? '<span>Sites où cet ICE porte un autre nom :</span> <b data-notr>' + (check.conflictCount || 0) + '</b>'
          : '<span>Sites qui confirment / sites consultés :</span> <b data-notr>' + (check.sourceCount || 0) + ' / ' + (check.consulted || 0) + '</b>'}</small></div>
        <div class="kyc-score" title="Score de confiance"><b>${check.score || 0}</b><small>/100</small></div></div>
      ${check.conflictCount ? '<p class="kyc-alert">⚠️ Le même ICE apparaît sous un autre nom : risque d’usurpation ou de fausse identité.</p>' : ''}
      ${rows ? `<div class="tw"><table class="kyc-table"><tr><th>Champ</th><th>Saisi</th><th>Trouvé sur le web</th><th>Concordance</th></tr>${rows}</table></div>` : ''}
      ${check.verdict === 'not_found' ? '<p class="note">Une entreprise peut exister sans apparaître sur les sites gratuits : vérifiez-la sur le registre officiel.</p>' : ''}
      <div class="kyc-ompic"><button class="sec sm" onclick="window.kycOmpic(this)" data-name="${esc(window.kycNameOf(check))}">🏛 Vérifier sur le registre officiel (OMPIC)</button>
        <small class="mut">Directinfo, gratuit : recherchez le nom pour voir le RC, le tribunal et le statut officiels.</small></div>
      <p class="note">${check.cached ? '<span>Résultat récent réutilisé (moins de 24 h)</span> · ' : ''}<span>${esc(when)}</span> · <span>Les valeurs divergentes indiquent entre parenthèses le nombre de sites concernés.</span></p>
      ${check.cached ? '<button class="sec sm" onclick="window.kyc(true)">Relancer une recherche complète</button>' : ''}
    </div>`;
};

// Name to search on Directinfo: the one found on the web, else the one typed
window.kycNameOf = function(check) {
  const f = (check.fields || []).find(x => x.key === 'name');
  return (f && (f.value || f.input)) || val('kyc-name') || '';
};
// Directinfo (OMPIC) cannot be queried by the app: copy the name, then open the official site
window.kycOmpic = async function(btn) {
  const name = btn && btn.dataset ? btn.dataset.name : '';
  if (name) {
    try { await navigator.clipboard.writeText(name); window.toast('Nom copié : collez-le dans la recherche Directinfo (Ctrl+V).', 5000); } catch (e) {}
  }
  window.open('https://www.directinfo.ma/', '_blank', 'noopener');
};

window.kyc = async function(force){
  const name = val('kyc-name'), rcCne = val('kyc-rc'), ice = val('ki').replace(/\s/g, ''), phone1 = val('kyc-phone1'), adresse = val('kyc-adresse'), city = val('kyc-city');
  if (!rcCne && !name) { window.toast('Renseignez au moins le nom ou le RC.'); return; }
  if (ice && !/^\d{15}$/.test(ice)) { window.toast('L’ICE doit comporter 15 chiffres.'); return; }
  const rs = $('rs'), btn = $('kyc-run');
  if (window._kycBusy) return;
  window._kycBusy = true; if (btn) btn.disabled = true;
  try {
    // A client record needs a name: without it, the KYC runs on the RC only and is not attached to a client
    const client = name ? await window.ensureClient({ nom: name, typeEnt: 'entreprise', rcCne, ice, phone1, adresse: [adresse, city].filter(Boolean).join(', ') }) : null;
    if (rs) rs.innerHTML = `<div class="kyc-wait"><span class="kyc-spin"></span><div><b>Recherche en cours…</b><br>
      <small>Annuaires d’entreprises, sources publiques, lecture des fiches puis comparaison. 30 à 90 secondes.</small></div></div>`;
    let check;
    try {
      check = await window.api.kycSearch({ name, ice, rc: rcCne, phone: phone1, address: adresse, city, clientId: client ? client.id : null, force: !!force });
    } catch (e) {
      if (rs) rs.innerHTML = `<div class="kyc-res ko"><b>✘ KYC impossible</b><br><small>${esc(e.message || e)}</small></div>`;
      return;
    }
    stats.kyc++;
    if (!check.cached) window.recordUsage('KYC', ice || (rcCne ? 'RC ' + rcCne : name));
    if (rs) rs.innerHTML = window.renderKyc(check);

    // Automatic vigilance incident only on a clear fraud signal (the ICE is used by another company).
    // A company absent from the free websites is NOT reported: many real companies are simply not listed.
    if (client && !check.cached && check.verdict === 'identity_conflict') {
      const created = await window.insertIncident(client, {
        cat: 'Fraude et comportements suspects',
        type: 'Fausse identité ou entreprise fictive',
        mTot: 0, mPaye: 0, retard: 0, d: new Date().toISOString().slice(0, 10), workflow: 'En vérification', origin: 'verification'
      });
      if (created) window.toast('⚠️ Incident réseau de vigilance créé suite au KYC ! Réf : ' + created.ref, 6000);
    }
  } finally {
    window._kycBusy = false; if (btn) btn.disabled = false;
  }
};

window.APP_ROWS.push(
  ['KYC Entreprise (recherche web)', 'Company KYC (web search)', 'معرفة عميل الشركة (بحث على الويب)'],
  ['15 chiffres', '15 digits', '15 رقمًا'],
  ['Ville', 'City', 'المدينة'],
  ['Ville du RC', 'City of the RC', 'مدينة السجل التجاري'], ['N° RC', 'RC no.', 'رقم السجل التجاري'],
  ['Le KYC interroge les annuaires d’entreprises marocains et d’autres sources publiques, puis compare les informations site par site. Durée : 30 à 90 secondes.',
   'KYC queries Moroccan company directories and other public sources, then compares the information site by site. Takes 30 to 90 seconds.',
   'يستعلم KYC من أدلة الشركات المغربية ومصادر عامة أخرى، ثم يقارن المعلومات موقعًا بموقع. المدة: من 30 إلى 90 ثانية.'],
  ['Recherche en cours…', 'Searching…', 'جارٍ البحث…'],
  ['Annuaires d’entreprises, sources publiques, lecture des fiches puis comparaison. 30 à 90 secondes.',
   'Company directories, public sources, reading the records, then comparison. 30 to 90 seconds.',
   'أدلة الشركات، المصادر العامة، قراءة البطاقات ثم المقارنة. من 30 إلى 90 ثانية.'],
  ['✘ KYC impossible', '✘ KYC failed', '✘ تعذّر إجراء KYC'],
  ['Entreprise existante', 'Company exists', 'الشركة موجودة'],
  ['Existence probable (une seule source)', 'Probably exists (single source)', 'وجود محتمل (مصدر واحد)'],
  ['Aucune trace de l’entreprise', 'No trace of the company', 'لا أثر للشركة'],
  ['ICE attribué à une autre entreprise', 'ICE belongs to another company', 'ICE مُسند لشركة أخرى'],
  ['⚠️ Le même ICE apparaît sous un autre nom : risque d’usurpation ou de fausse identité.',
   '⚠️ The same ICE appears under another name: risk of impersonation or false identity.',
   '⚠️ يظهر نفس ICE باسم آخر: خطر انتحال أو هوية مزيفة.'],
  ['Champ', 'Field', 'الحقل'], ['Saisi', 'Entered', 'المُدخل'], ['Trouvé sur le web', 'Found on the web', 'ما وُجد على الويب'],
  ['Concordance', 'Match', 'التطابق'], ['Score de confiance', 'Confidence score', 'درجة الثقة'],
  ['✔ Concordant', '✔ Match', '✔ مطابق'], ['✘ Différent', '✘ Different', '✘ مختلف'], ['✘ Divergent', '✘ Conflicting', '✘ متضارب'],
  ['● 1 source', '● 1 source', '● مصدر واحد'], ['— Non trouvé', '— Not found', '— غير موجود'],
  ['Raison sociale', 'Company name', 'الاسم التجاري'], ['Forme juridique', 'Legal form', 'الشكل القانوني'], ['Capital', 'Share capital', 'رأس المال'],
  ['Activité', 'Activity', 'النشاط'], ['Création', 'Founded', 'تاريخ التأسيس'], ['Dirigeant', 'Manager', 'المسير'], ['Statut légal', 'Legal status', 'الوضع القانوني'],
  ['Les valeurs divergentes indiquent entre parenthèses le nombre de sites concernés.',
   'For conflicting values, the number of sites is shown in brackets.', 'بالنسبة للقيم المتضاربة، يُبيَّن عدد المواقع بين قوسين.'],
  ['Résultat récent réutilisé (moins de 24 h)', 'Recent result re-used (less than 24 h)', 'تمت إعادة استخدام نتيجة حديثة (أقل من 24 ساعة)'],
  ['KYC web', 'Web KYC', 'KYC على الويب'],
  ['Aucun KYC web réalisé pour cette entité.', 'No web KYC run for this entity yet.', 'لم يُجرَ أي KYC على الويب لهذا الكيان بعد.'],
  ['Non confirmée par les sources publiques', 'Not confirmed by public sources', 'غير مؤكدة من طرف المصادر العامة'],
  ['* Renseignez au moins le nom ou le RC. Les petites fautes de frappe dans le nom sont tolérées.', '* Enter at least the name or the RC. Small typos in the name are tolerated.', '* أدخل على الأقل الاسم أو رقم السجل التجاري. يتم التسامح مع الأخطاء الإملائية البسيطة في الاسم.'],
  ['Renseignez au moins le nom ou le RC.', 'Enter at least the name or the RC.', 'أدخل على الأقل الاسم أو رقم السجل التجاري.'],
  ['Une entreprise peut exister sans apparaître sur les sites gratuits : vérifiez-la sur le registre officiel.', 'A company can exist without appearing on free websites: check it on the official register.', 'قد تكون الشركة موجودة دون أن تظهر على المواقع المجانية: تحقق منها في السجل الرسمي.'],
  ['🏛 Vérifier sur le registre officiel (OMPIC)', '🏛 Check on the official register (OMPIC)', '🏛 التحقق في السجل الرسمي (OMPIC)'],
  ['Directinfo, gratuit : recherchez le nom pour voir le RC, le tribunal et le statut officiels.', 'Directinfo, free: search the name to see the official RC, court and status.', 'Directinfo، مجاني: ابحث عن الاسم لرؤية رقم السجل والمحكمة والوضع الرسمي.'],
  ['Nom copié : collez-le dans la recherche Directinfo (Ctrl+V).', 'Name copied: paste it into the Directinfo search (Ctrl+V).', 'تم نسخ الاسم: الصقه في بحث Directinfo (Ctrl+V).'],
  ['Relancer une recherche complète', 'Run a full search again', 'إعادة بحث كامل'],
  ['Sites qui confirment / sites consultés :', 'Confirming sites / sites consulted:', 'المواقع المؤكِّدة / المواقع التي تمت استشارتها:'],
  ['Sites où cet ICE porte un autre nom :', 'Sites where this ICE has another name:', 'المواقع التي يحمل فيها هذا ICE اسمًا آخر:'],
  ['⚠️ Incident réseau de vigilance créé suite au KYC ! Réf : ', '⚠️ Network vigilance incident created after the KYC! Ref: ', '⚠️ تم إنشاء حادث يقظة على الشبكة إثر KYC! المرجع: '],
  ['L’ICE doit comporter 15 chiffres.', 'The ICE must have 15 digits.', 'يجب أن يتكون ICE من 15 رقمًا.']
);

// Client record: latest web KYC of this entity (RLS: staff see all, a partner sees his own runs)
window.loadKycFiche = async function(clientId) {
  const box = $('kyc-fiche');
  if (!box || !window.supabaseClient) return;
  const { data, error } = await window.supabaseClient.from('kyc_checks')
    .select('id, verdict, score, source_count, consulted, conflict_count, fields, created_at')
    .eq('client_id', clientId).eq('status', 'done').order('created_at', { ascending: false }).limit(1);
  if (window._ficheId !== clientId || !$('kyc-fiche')) return;          // the user opened another record meanwhile
  if (error) { box.innerHTML = ''; return; }
  const r = data && data[0];
  box.innerHTML = `<div class="sec"><div class="sec-head sh-1">KYC web</div><div class="sec-body tint-1">${r
    ? window.renderKyc({ id: r.id, verdict: r.verdict, score: r.score, sourceCount: r.source_count, consulted: r.consulted,
        conflictCount: r.conflict_count, fields: r.fields, created_at: r.created_at })
    : '<p class="mut">Aucun KYC web réalisé pour cette entité.</p>'}</div></div>`;
};
