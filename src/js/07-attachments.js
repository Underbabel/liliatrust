// ---------- attachments (private storage bucket "incident-files") ----------
window.FILE_TYPES = {
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
};
window.FILE_ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx';
window.FILE_MAX = 10 * 1024 * 1024;
window.FILE_MAX_COUNT = 5;
window.fileMime = f => window.FILE_TYPES[(String(f.name).split('.').pop() || '').toLowerCase()] || '';
window.checkFiles = function(files) {
  if (files.length > window.FILE_MAX_COUNT) return `Maximum ${window.FILE_MAX_COUNT} fichiers à la fois.`;
  for (const f of files) {
    if (!window.fileMime(f)) return `Type non autorisé : ${f.name} (PDF, JPG, PNG, WEBP, DOCX, XLSX).`;
    if (f.size > window.FILE_MAX) return `${f.name} dépasse 10 Mo.`;
    if (f.size === 0) return `${f.name} est vide.`;
  }
  return '';
};
window.uploadFiles = async function(incidentId, files) {
  const c = window.supabaseClient;
  let ok = 0; const failed = [];
  for (const f of files) {
    const safe = f.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.\-]+/g, '_').slice(-80);
    const path = `${incidentId}/${window.uid()}-${safe}`;
    const mime = window.fileMime(f);
    const up = await c.storage.from('incident-files').upload(path, f, { contentType: mime, upsert: false });
    if (up.error) { failed.push(`${f.name} (${up.error.message})`); continue; }
    const ins = await c.from('incident_files').insert({ incident_id: incidentId, path, name: f.name, size: f.size, mime });
    if (ins.error) {
      failed.push(`${f.name} (${ins.error.message})`);
      try { await c.storage.from('incident-files').remove([path]); } catch (e) {}
      continue;
    }
    ok++;
  }
  return { ok, failed };
};
window.openFile = async function(path) {
  const { data, error } = await window.supabaseClient.storage.from('incident-files').createSignedUrl(path, 60);
  if (error || !data?.signedUrl) { window.toast('Ouverture impossible : ' + (error?.message || 'lien indisponible'), 6000); return; }
  window.open(data.signedUrl, '_blank', 'noopener');
};
window.addFilesToIncident = async function(incUid, btn) {
  const input = $('det-file');
  const files = input ? Array.from(input.files) : [];
  if (!files.length) { window.toast('Choisissez au moins un fichier.'); return; }
  const bad = window.checkFiles(files);
  if (bad) { window.toast(bad, 6000); return; }
  if (btn) { btn.disabled = true; btn.textContent = 'Envoi…'; }
  try {
    const r = await window.uploadFiles(incUid, files);
    await window.loadData();
    window.toast(r.failed.length ? `${r.ok} fichier(s) ajouté(s). Échec : ${r.failed.join(' ; ')}` : `${r.ok} fichier(s) ajouté(s).`, r.failed.length ? 9000 : 2600);
    window.viewIncidentDetail(incUid);
  } finally { if (btn) { btn.disabled = false; btn.textContent = 'Ajouter'; } }
};

