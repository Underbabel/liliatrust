// ---------- Administration > Traitement des dossiers : SLA dashboard, delays per type / urgency, automatic responsible agent ----------
window._slaDays = 90;
window._slaStats = null;

window.handlingTabHtml = function() {
  return `
  <div class="card">
    <h3>Tableau de bord SLA</h3>
    <p class="note">Le SLA mesure le délai de prise en charge : du dépôt du dossier à sa première assignation à un cabinet juridique ou à une société de recouvrement.</p>
    <div class="f" style="align-items:end">
      <div><label>Période</label><select id="sla-days" onchange="window.setSlaDays(this.value)">
        ${[['30', '30 derniers jours'], ['90', '90 derniers jours'], ['365', '12 derniers mois'], ['', 'Depuis le début']]
          .map(o => `<option value="${o[0]}"${String(window._slaDays == null ? '' : window._slaDays) === o[0] ? ' selected' : ''}>${o[1]}</option>`).join('')}
      </select></div>
    </div>
    <div id="sla-dash" style="margin-top:12px"><p class="mut">Chargement…</p></div>
  </div>
  ${window.handlingSettingsHtml()}`;
};

window.handlingSettingsHtml = function() {
  const rules = D.slaRules || [], h = D.handling;
  if (!rules.length || !h) return `<div class="card"><p class="note">Les paramètres de traitement des dossiers sont indisponibles : exécutez la dernière version du script SQL (section 11b).</p></div>`;
  const agents = D.users.filter(u => u.role === 'AGENT' && u.active);
  const excl = new Set(h.excluded_agents || []);
  const order = { Juridique: 0, Recouvrement: 1, Normale: 0, Urgente: 1 };
  const sorted = rules.slice().sort((a, b) => order[a.kind] - order[b.kind] || order[a.urgency] - order[b.urgency]);
  const mode = (v, label, desc) => `<label class="hs-mode"><input type="radio" name="hs-mode" value="${v}"${h.auto_mode === v ? ' checked' : ''}> <b>${label}</b><br><small class="mut">${desc}</small></label>`;
  return `
  <div class="card">
    <h3>Délais de prise en charge</h3>
    <p class="note">Le délai court dès l’ouverture du dossier et s’arrête à sa première assignation à une société. Un rappel est envoyé quand le pourcentage choisi du délai est écoulé, puis une alerte au dépassement. Les nouveaux délais s’appliquent aussi aux dossiers encore non pris en charge.</p>
    <div class="tw"><table>
      <tr><th>Type de dossier</th><th>Urgence</th><th>Délai (heures)</th><th>Rappel (% du délai)</th></tr>
      ${sorted.map(r => {
        const id = r.kind + '-' + r.urgency;
        return `<tr><td>${esc(window.CASE_LABEL[r.kind].title)}</td><td>${r.urgency === 'Urgente' ? '<span class="badge r">Urgente</span>' : '<span class="badge n">Normale</span>'}</td>
          <td><input id="hs-h-${id}" type="number" min="1" max="720" step="1" value="${esc(r.hours)}" style="max-width:110px"></td>
          <td><input id="hs-p-${id}" type="number" min="10" max="95" step="1" value="${esc(r.reminder_pct)}" style="max-width:110px"></td></tr>`;
      }).join('')}
    </table></div>
    <p class="note">Exemple : 48 h avec un rappel à 75 % déclenche le rappel après 36 h. Un dossier devient « Urgent » quand un administrateur ou un agent le décide (fiche du dossier ou tableau ci-dessus).</p>
  </div>
  <div class="card">
    <h3>Attribution automatique à un agent</h3>
    <p class="note">Chaque nouveau dossier reçoit un agent responsable. Il reçoit les rappels et les alertes du dossier (les administrateurs reçoivent les alertes de dépassement). L’agent qui assigne le dossier à une société en devient le responsable.</p>
    <div class="hs-modes">
      ${mode('off', 'Manuelle', 'Aucun responsable automatique : le premier agent qui prend le dossier en charge en devient le responsable.')}
      ${mode('least_load', 'Agent le moins chargé', 'Le dossier va à l’agent qui a le moins de dossiers ouverts.')}
      ${mode('round_robin', 'Rotation', 'Les dossiers sont répartis à tour de rôle, quel que soit le nombre de dossiers ouverts.')}
    </div>
    <h4 style="margin:14px 0 6px">Agents inclus dans l’attribution automatique</h4>
    ${agents.length ? agents.map(a => `<label class="hs-agent-row"><input type="checkbox" class="hs-agent" value="${esc(a.id)}"${excl.has(a.id) ? '' : ' checked'}> ${esc(a.name)}</label>`).join('')
      : '<p class="mut">Aucun agent actif.</p>'}
    <p class="note">Décochez un agent absent pour ne plus lui attribuer de dossiers. Les dossiers déjà attribués restent à leur responsable : un administrateur peut les réattribuer.</p>
    <br><button onclick="window.saveHandling(this)">Enregistrer les paramètres</button>
    <p class="note" id="cron-status" style="margin-top:12px"></p>
  </div>`;
};

window.setSlaDays = function(v) { window._slaDays = v === '' ? null : Number(v); window._slaStats = null; window.renderSlaDash(); window.loadHandling(); };

window.loadHandling = async function() {
  if (!window.supabaseClient) return;
  const days = window._slaDays;
  const { data, error } = await window.supabaseClient.rpc('sla_stats', { p_days: days });
  if (days !== window._slaDays) return;   // the period changed meanwhile
  window._slaStats = error ? { error: error.message } : data;
  window.renderSlaDash();
};

window.renderSlaDash = function() {
  const box = $('sla-dash'); if (!box) return;
  const s = window._slaStats;
  const cs = $('cron-status');
  if (!s) { box.innerHTML = '<p class="mut">Chargement…</p>'; return; }
  if (s.error) { box.innerHTML = `<p class="note">Tableau de bord indisponible : ${esc(s.error)}</p>`; return; }
  if (cs) {
    const last = s.cron_last_at ? new Date(s.cron_last_at) : null;
    const fresh = last && (Date.now() - last.getTime()) < 40 * 60000;
    cs.innerHTML = fresh
      ? `<span class="badge g">Contrôle serveur actif</span> <span>Dernière exécution planifiée :</span> ${esc(last.toLocaleString('fr-FR'))} <span>Les alertes partent même sans session ouverte.</span>`
      : `<span class="badge o">Contrôle serveur non détecté</span> <span>Aucune exécution planifiée récente.</span> ${last ? esc(last.toLocaleString('fr-FR')) : ''} <span>Activez l’extension pg_cron puis exécutez le script SQL (section 11b) ; en attendant, le contrôle ne tourne que lorsqu’un membre de l’équipe a l’application ouverte.</span>`;
  }
  const t = s.total || {};
  const rateCls = r => r == null ? 'n' : r >= 90 ? 'g' : r >= 70 ? 'o' : 'r';
  const rate = r => r == null ? '—' : String(r).replace('.', ',') + ' %';
  const watch = s.watch || [];
  const late = watch.filter(w => w.state === 'late').length, risk = watch.filter(w => w.state === 'reminder').length;
  const agents = D.users.filter(u => u.role === 'AGENT' && u.active);
  const stBadge = st => st === 'late' ? '<span class="badge r">En retard</span>' : st === 'reminder' ? '<span class="badge o">À risque</span>' : '<span class="badge g">Dans le délai</span>';
  box.innerHTML = `
    <div class="grid">
      <div class="card grad-1"><div class="mut">Taux de respect du SLA</div><div class="kpi">${rate(t.rate)}</div>
        <div class="sla-bar" role="img" aria-label="Taux de respect"><i style="width:${Math.max(0, Math.min(100, Number(t.rate) || 0))}%"></i></div></div>
      <div class="card grad-2"><div class="mut">Délai moyen de prise en charge</div><div class="kpi">${window.fmtHours(t.avg_hours)}</div></div>
      <div class="card grad-3"><div class="mut">Dossiers suivis</div><div class="kpi">${esc(t.cases || 0)}</div>
        <small class="mut">${esc(t.met || 0)} <span>dans le délai</span> · ${esc(t.breached || 0)} <span>hors délai</span> · ${esc(t.running || 0)} <span>en cours</span></small></div>
      <div class="card grad-4"><div class="mut">À traiter maintenant</div><div class="kpi">${late + risk}</div>
        <small class="mut">${late} <span>en retard</span> · ${risk} <span>à risque</span></small></div>
    </div>
    <h4 style="margin:18px 0 6px">Par type de dossier et urgence</h4>
    <div class="tw"><table>
      <tr><th>Type de dossier</th><th>Urgence</th><th>Délai</th><th>Dossiers</th><th>Dans le délai</th><th>Hors délai</th><th>En cours</th><th>Taux</th><th>Délai moyen</th></tr>
      ${(s.by_kind || []).map(k => `<tr><td>${esc(window.CASE_LABEL[k.kind].title)}</td><td>${k.urgency === 'Urgente' ? '<span class="badge r">Urgente</span>' : '<span class="badge n">Normale</span>'}</td>
        <td>${esc(k.limit_hours)} h</td><td>${esc(k.cases)}</td><td>${esc(k.met)}</td><td>${esc(k.breached)}</td><td>${esc(k.running)}</td>
        <td><span class="badge ${rateCls(k.rate)}">${rate(k.rate)}</span></td><td>${window.fmtHours(k.avg_hours)}</td></tr>`).join('') || '<tr><td colspan="9">Aucun dossier sur la période.</td></tr>'}
    </table></div>
    <h4 style="margin:18px 0 6px">Par agent responsable</h4>
    <div class="tw"><table>
      <tr><th>Agent</th><th>Dossiers</th><th>Ouverts</th><th>Dans le délai</th><th>Hors délai</th><th>Taux</th><th>Délai moyen</th></tr>
      ${(s.by_agent || []).map(a => `<tr><td>${a.id ? esc(a.name) : '<em>Sans responsable</em>'}</td><td>${esc(a.cases)}</td><td>${esc(a.open)}</td><td>${esc(a.met)}</td><td>${esc(a.breached)}</td>
        <td><span class="badge ${rateCls(a.rate)}">${rate(a.rate)}</span></td><td>${window.fmtHours(a.avg_hours)}</td></tr>`).join('') || '<tr><td colspan="7">Aucun dossier sur la période.</td></tr>'}
    </table></div>
    <h4 style="margin:18px 0 6px">Dossiers en attente de prise en charge</h4>
    <div class="tw"><table>
      <tr><th>Dossier</th><th>Client</th><th>Urgence</th><th>Responsable</th><th>Écoulé</th><th>Délai</th><th>État</th></tr>
      ${watch.map(w => `<tr class="${w.state === 'late' ? 'sla-late' : ''}">
        <td><a href="javascript:void(0)" class="lnk" data-id="${esc(w.id)}" title="Consulter le dossier" onclick="window.viewCase(this.dataset.id)">${esc(w.n)}</a></td>
        <td>${esc(w.client)}</td>
        <td><select data-id="${esc(w.id)}" onchange="window.setCaseUrgency(this.dataset.id, this.value)"><option value="Normale"${w.urgency === 'Normale' ? ' selected' : ''}>Normale</option><option value="Urgente"${w.urgency === 'Urgente' ? ' selected' : ''}>Urgente</option></select></td>
        <td><select data-id="${esc(w.id)}" onchange="window.setCaseOwner(this.dataset.id, this.value)">
          ${w.owner_name ? '' : '<option value="" selected disabled>— Choisir un agent —</option>'}
          ${agents.map(a => `<option value="${esc(a.id)}"${a.name === w.owner_name ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</select></td>
        <td>${window.fmtHours(w.elapsed_hours)}</td><td>${esc(w.limit_hours)} h</td><td>${stBadge(w.state)}</td></tr>`).join('') || '<tr><td colspan="7">Aucun dossier en attente de prise en charge.</td></tr>'}
    </table></div>`;
};

window.saveHandling = async function(btn) {
  const rules = [];
  for (const r of (D.slaRules || [])) {
    const id = r.kind + '-' + r.urgency;
    const h = Number($('hs-h-' + id).value), p = Number($('hs-p-' + id).value);
    if (!Number.isInteger(h) || h < 1 || h > 720) { window.toast('Le délai doit être un nombre entier d’heures entre 1 et 720.', 6000); return; }
    if (!Number.isInteger(p) || p < 10 || p > 95) { window.toast('Le rappel doit être compris entre 10 % et 95 % du délai.', 6000); return; }
    rules.push({ kind: r.kind, urgency: r.urgency, hours: h, reminder_pct: p });
  }
  const checked = document.querySelector('input[name="hs-mode"]:checked');
  const mode = checked ? checked.value : 'off';
  const excluded = [...document.querySelectorAll('.hs-agent')].filter(x => !x.checked).map(x => x.value);
  if (btn) btn.disabled = true;
  const { error } = await window.supabaseClient.rpc('save_case_handling', { p_rules: rules, p_mode: mode, p_excluded: excluded });
  if (btn) btn.disabled = false;
  if (error) { window.toast('Enregistrement refusé : ' + error.message, 7000); return; }
  window.toast('Paramètres enregistrés.');
  await window.loadData();
  window.go('admin');
};

// Change of urgency (ADMIN / AGENT) and of responsible agent (ADMIN)
window.afterHandlingChange = async function(from, id) {
  await window.loadData();
  const a = document.querySelector('nav a.on');
  if (a) window.go(a.dataset.p);
  if (from === 'modal' && id) window.viewCase(id);
};
window.setCaseUrgency = async function(id, val, from) {
  const { error } = await window.supabaseClient.rpc('set_case_urgency', { p_case: id, p_urgency: val });
  if (error) window.toast('Modification refusée : ' + error.message, 7000); else window.toast('Urgence mise à jour.');
  await window.afterHandlingChange(from, id);
};
window.setCaseOwner = async function(id, val, from) {
  if (!val) return;
  const { error } = await window.supabaseClient.rpc('set_case_owner', { p_case: id, p_agent: val });
  if (error) window.toast('Modification refusée : ' + error.message, 7000); else window.toast('Responsable mis à jour.');
  await window.afterHandlingChange(from, id);
};

// ---------- translations (FR source, EN, AR) ----------
window.HANDLING_ROWS = [
  ['📋 Traitement des dossiers', '📋 Case handling', '📋 معالجة الملفات'],
  ['Tableau de bord SLA', 'SLA dashboard', 'لوحة متابعة اتفاقية مستوى الخدمة (SLA)'],
  ['Le SLA mesure le délai de prise en charge : du dépôt du dossier à sa première assignation à un cabinet juridique ou à une société de recouvrement.', 'The SLA measures the handling time: from the moment the case is opened to its first assignment to a law firm or a collection company.', 'تقيس اتفاقية مستوى الخدمة أجل التكفل: من فتح الملف إلى أول إسناد له إلى مكتب قانوني أو شركة تحصيل.'],
  ['Période', 'Period', 'الفترة'],
  ['30 derniers jours', 'Last 30 days', 'آخر 30 يومًا'],
  ['90 derniers jours', 'Last 90 days', 'آخر 90 يومًا'],
  ['12 derniers mois', 'Last 12 months', 'آخر 12 شهرًا'],
  ['Depuis le début', 'Since the beginning', 'منذ البداية'],
  ['Chargement…', 'Loading…', 'جارٍ التحميل…'],
  ['Les paramètres de traitement des dossiers sont indisponibles : exécutez la dernière version du script SQL (section 11b).', 'Case handling settings are unavailable: run the latest version of the SQL script (section 11b).', 'إعدادات معالجة الملفات غير متوفرة: نفّذ أحدث نسخة من سكريبت SQL (القسم 11b).'],
  ['Délais de prise en charge', 'Handling deadlines', 'آجال التكفل'],
  ['Le délai court dès l’ouverture du dossier et s’arrête à sa première assignation à une société. Un rappel est envoyé quand le pourcentage choisi du délai est écoulé, puis une alerte au dépassement. Les nouveaux délais s’appliquent aussi aux dossiers encore non pris en charge.', 'The deadline starts when the case is opened and stops at its first assignment to a firm. A reminder is sent when the chosen share of the deadline has elapsed, then an alert when it is exceeded. New deadlines also apply to cases not yet handled.', 'يبدأ الأجل عند فتح الملف ويتوقف عند أول إسناد له إلى شركة. يُرسل تذكير عند انقضاء النسبة المحددة من الأجل، ثم تنبيه عند تجاوزه. تسري الآجال الجديدة أيضًا على الملفات التي لم يتم التكفل بها بعد.'],
  ['Type de dossier', 'Case type', 'نوع الملف'],
  ['Urgence', 'Urgency', 'الاستعجال'],
  ['Urgente', 'Urgent', 'مستعجل'],
  ['Normale', 'Normal', 'عادي'],
  ['Urgent', 'Urgent', 'مستعجل'],
  ['Délai (heures)', 'Deadline (hours)', 'الأجل (بالساعات)'],
  ['Rappel (% du délai)', 'Reminder (% of the deadline)', 'التذكير (% من الأجل)'],
  ['Exemple : 48 h avec un rappel à 75 % déclenche le rappel après 36 h. Un dossier devient « Urgent » quand un administrateur ou un agent le décide (fiche du dossier ou tableau ci-dessus).', 'Example: 48 h with a reminder at 75% triggers the reminder after 36 h. A case becomes “Urgent” when an administrator or an agent decides so (case sheet or the table above).', 'مثال: أجل 48 ساعة مع تذكير عند 75% يُرسل التذكير بعد 36 ساعة. يصبح الملف «مستعجلًا» حين يقرر ذلك مسؤول أو وكيل (بطاقة الملف أو الجدول أعلاه).'],
  ['Attribution automatique à un agent', 'Automatic assignment to an agent', 'الإسناد الآلي إلى وكيل'],
  ['Chaque nouveau dossier reçoit un agent responsable. Il reçoit les rappels et les alertes du dossier (les administrateurs reçoivent les alertes de dépassement). L’agent qui assigne le dossier à une société en devient le responsable.', 'Each new case is given a responsible agent. They receive the reminders and alerts of the case (administrators receive the overdue alerts). The agent who assigns the case to a firm becomes its responsible agent.', 'يُسند كل ملف جديد إلى وكيل مسؤول. يتلقى تذكيرات وتنبيهات الملف (ويتلقى المسؤولون تنبيهات التجاوز). والوكيل الذي يسند الملف إلى شركة يصبح هو المسؤول عنه.'],
  ['Manuelle', 'Manual', 'يدوي'],
  ['Aucun responsable automatique : le premier agent qui prend le dossier en charge en devient le responsable.', 'No automatic owner: the first agent who takes the case in charge becomes its responsible agent.', 'لا مسؤول آلي: أول وكيل يتكفل بالملف يصبح هو المسؤول عنه.'],
  ['Agent le moins chargé', 'Least loaded agent', 'الوكيل الأقل انشغالًا'],
  ['Le dossier va à l’agent qui a le moins de dossiers ouverts.', 'The case goes to the agent with the fewest open cases.', 'يُسند الملف إلى الوكيل الذي لديه أقل عدد من الملفات المفتوحة.'],
  ['Rotation', 'Rotation', 'التناوب'],
  ['Les dossiers sont répartis à tour de rôle, quel que soit le nombre de dossiers ouverts.', 'Cases are shared in turn, whatever the number of open cases.', 'تُوزَّع الملفات بالتناوب مهما كان عدد الملفات المفتوحة.'],
  ['Agents inclus dans l’attribution automatique', 'Agents included in the automatic assignment', 'الوكلاء المشمولون بالإسناد الآلي'],
  ['Aucun agent actif.', 'No active agent.', 'لا يوجد وكيل نشط.'],
  ['Décochez un agent absent pour ne plus lui attribuer de dossiers. Les dossiers déjà attribués restent à leur responsable : un administrateur peut les réattribuer.', 'Untick an absent agent to stop assigning cases to them. Cases already assigned stay with their responsible agent: an administrator can reassign them.', 'ألغِ تحديد الوكيل الغائب حتى لا تُسند إليه ملفات جديدة. تبقى الملفات المسندة لدى مسؤولها، ويمكن للمسؤول إعادة إسنادها.'],
  ['Enregistrer les paramètres', 'Save settings', 'حفظ الإعدادات'],
  ['Taux de respect du SLA', 'SLA compliance rate', 'نسبة احترام اتفاقية مستوى الخدمة'],
  ['Délai moyen de prise en charge', 'Average handling time', 'متوسط أجل التكفل'],
  ['Dossiers suivis', 'Cases tracked', 'الملفات المتتبَّعة'],
  ['À traiter maintenant', 'To handle now', 'للمعالجة الآن'],
  ['dans le délai', 'within deadline', 'ضمن الأجل'],
  ['hors délai', 'outside deadline', 'خارج الأجل'],
  ['en cours', 'in progress', 'قيد المعالجة'],
  ['en retard', 'late', 'متأخر'],
  ['à risque', 'at risk', 'مهدَّد'],
  ['Par type de dossier et urgence', 'By case type and urgency', 'حسب نوع الملف والاستعجال'],
  ['Délai', 'Deadline', 'الأجل'],
  ['Dossiers', 'Cases', 'الملفات'],
  ['Dans le délai', 'Within deadline', 'ضمن الأجل'],
  ['Hors délai', 'Outside deadline', 'خارج الأجل'],
  ['En cours', 'In progress', 'قيد المعالجة'],
  ['Taux', 'Rate', 'النسبة'],
  ['Délai moyen', 'Average time', 'المتوسط'],
  ['Aucun dossier sur la période.', 'No case in the period.', 'لا توجد ملفات في هذه الفترة.'],
  ['Par agent responsable', 'By responsible agent', 'حسب الوكيل المسؤول'],
  ['Agent', 'Agent', 'الوكيل'],
  ['Ouverts', 'Open', 'المفتوحة'],
  ['Sans responsable', 'No responsible agent', 'بدون مسؤول'],
  ['Dossiers en attente de prise en charge', 'Cases waiting to be taken in charge', 'ملفات في انتظار التكفل'],
  ['Dossier', 'Case', 'الملف'],
  ['Client', 'Client', 'العميل'],
  ['Responsable', 'Responsible agent', 'المسؤول'],
  ['Écoulé', 'Elapsed', 'المنقضي'],
  ['État', 'Status', 'الحالة'],
  ['— Choisir un agent —', '— Choose an agent —', '— اختر وكيلًا —'],
  ['En retard', 'Late', 'متأخر'],
  ['À risque', 'At risk', 'مهدَّد'],
  ['Dans le délai', 'Within deadline', 'ضمن الأجل'],
  ['Aucun dossier en attente de prise en charge.', 'No case waiting to be taken in charge.', 'لا توجد ملفات في انتظار التكفل.'],
  ['Contrôle serveur actif', 'Server check active', 'المراقبة على الخادم مفعّلة'],
  ['Contrôle serveur non détecté', 'Server check not detected', 'لم يتم رصد المراقبة على الخادم'],
  ['Dernière exécution planifiée :', 'Last scheduled run:', 'آخر تشغيل مجدول:'],
  ['Les alertes partent même sans session ouverte.', 'Alerts are sent even when nobody is logged in.', 'تُرسل التنبيهات حتى دون وجود جلسة مفتوحة.'],
  ['Aucune exécution planifiée récente.', 'No recent scheduled run.', 'لا يوجد تشغيل مجدول حديث.'],
  ['Activez l’extension pg_cron puis exécutez le script SQL (section 11b) ; en attendant, le contrôle ne tourne que lorsqu’un membre de l’équipe a l’application ouverte.', 'Enable the pg_cron extension then run the SQL script (section 11b); meanwhile the check only runs when a team member has the app open.', 'فعّل إضافة pg_cron ثم نفّذ سكريبت SQL (القسم 11b)؛ وإلى ذلك الحين لا تعمل المراقبة إلا عندما يكون أحد أعضاء الفريق فاتحًا التطبيق.'],
  ['Le délai doit être un nombre entier d’heures entre 1 et 720.', 'The deadline must be a whole number of hours between 1 and 720.', 'يجب أن يكون الأجل عددًا صحيحًا من الساعات بين 1 و720.'],
  ['Le rappel doit être compris entre 10 % et 95 % du délai.', 'The reminder must be between 10% and 95% of the deadline.', 'يجب أن يكون التذكير بين 10% و95% من الأجل.'],
  ['Paramètres enregistrés.', 'Settings saved.', 'تم حفظ الإعدادات.'],
  ['Enregistrement refusé : ', 'Saving refused: ', 'تم رفض الحفظ: '],
  ['Modification refusée : ', 'Change refused: ', 'تم رفض التعديل: '],
  ['Urgence mise à jour.', 'Urgency updated.', 'تم تحديث درجة الاستعجال.'],
  ['Responsable mis à jour.', 'Responsible agent updated.', 'تم تحديث المسؤول.'],
  ['Délai de prise en charge', 'Handling deadline', 'أجل التكفل'],
  ['Non attribué', 'Not assigned', 'غير مسند'],
  ['Dépassé', 'Exceeded', 'تم تجاوزه'],
  ['Bientôt atteint', 'Almost reached', 'يقترب من نهايته'],
  ['Dossier attribué', 'Case assigned', 'تم إسناد ملف'],
  ['Délai bientôt atteint', 'Deadline almost reached', 'الأجل يقترب من نهايته'],
  ['Rappel : délai bientôt atteint', 'Reminder: deadline almost reached', 'تذكير: الأجل يقترب من نهايته']
];
