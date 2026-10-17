// ---------- helpers ----------
// Escape every piece of user-provided text before it is placed in the page (prevents script injection)
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
window.esc = esc;
const $ = id => document.getElementById(id);
const val = id => { const e = $(id); return e ? String(e.value).trim() : ''; };
const isEmail = s => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
window.uid = () => (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);
window.fmtDt = v => { try { return new Date(v).toLocaleString('fr-FR'); } catch (e) { return String(v || ''); } };
window.fmtSize = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' Mo' : Math.max(1, Math.round((n || 0) / 1024)) + ' Ko';
window.mad = n => Number(n || 0).toLocaleString('fr-FR') + ' MAD';
window.toast = (t, ms) => { const e = $('toast'); if (e) { e.textContent = t; e.style.display = 'block'; clearTimeout(window._toastT); window._toastT = setTimeout(() => e.style.display = 'none', ms || 2600); } };
const BASE_TITLE = document.title;

window.SECTORS = ['Agroalimentaire','Commerce de gros / Distribution','Import / Export','Industrie / Fabrication','Matériaux de construction','Textile / Habillement','Pharmaceutique / Médical','Électronique / Informatique','Transport / Logistique','Services','Autre'];
window.sectorOptions = sel => `<option value="">Sélectionner un secteur</option>` + window.SECTORS.map(s => `<option${s === sel ? ' selected' : ''}>${esc(s)}</option>`).join('');

