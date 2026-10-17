// ---------- start ----------
document.addEventListener('DOMContentLoaded', () => {
  if ($('um-lang')) $('um-lang').innerHTML = window.langSwitchHtml();
  if ($('login-lang')) $('login-lang').innerHTML = window.langSwitchHtml();
  window.setLang(window.getSavedLang(), true);
  const loginForm = $('login-form');
  if (loginForm) loginForm.addEventListener('submit', window.handleLogin);
  const rm = $('remember-me');
  if (rm) rm.checked = window.getRemember();
  window.tryResume();
});
