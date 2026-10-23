// ---------- start ----------
document.addEventListener('DOMContentLoaded', () => {
  if ($('um-lang')) $('um-lang').innerHTML = window.langSwitchHtml();
  if ($('login-lang')) $('login-lang').innerHTML = window.langSwitchHtml();
  window.setLang(window.getSavedLang(), true);
  const loginForm = $('login-form');
  if (loginForm) loginForm.addEventListener('submit', window.handleLogin);
  const rm = $('remember-me');
  if (rm) rm.checked = window.getRemember();
  const ia = $('install-app');
  if (ia && /Android/i.test(navigator.userAgent) && !window.isAppMode()) ia.style.display = '';
  window.tryResume();
});
// Installable app: keeps the page shell available offline (no data is ever stored by the service worker)
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(e => console.warn('Service worker unavailable:', e)); });
}
