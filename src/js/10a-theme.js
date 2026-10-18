// ---------- theme: light / dark switch in the account menu (choice kept in this browser) ----------
window.themeNow = function() {
  const t = document.documentElement.getAttribute('data-theme');
  if (t === 'dark' || t === 'light') return t;
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
};
window.refreshThemeSwitch = function() {
  const b = document.getElementById('um-theme');
  if (b) b.setAttribute('aria-checked', window.themeNow() === 'dark' ? 'true' : 'false');
  document.querySelectorAll('meta[name="theme-color"]').forEach(m => m.setAttribute('content', window.themeNow() === 'dark' ? '#0d1a26' : '#2f6ab5'));
};
window.setTheme = function(t) {
  if (t !== 'dark' && t !== 'light') return;
  document.documentElement.setAttribute('data-theme', t);
  try { localStorage.setItem('lt_theme', t); } catch (e) {}
  window.refreshThemeSwitch();
};
window.toggleTheme = function() { window.setTheme(window.themeNow() === 'dark' ? 'light' : 'dark'); };
if (window.matchMedia) {
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const onSys = () => { let saved = null; try { saved = localStorage.getItem('lt_theme'); } catch (e) {} if (!saved) window.refreshThemeSwitch(); };
  if (mq.addEventListener) mq.addEventListener('change', onSys);
}
document.addEventListener('DOMContentLoaded', window.refreshThemeSwitch);
