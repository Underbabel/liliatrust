// ---------- administration: tabs ----------
window._adminTab = 'users';
window.setAdminTab = function(t) { window._adminTab = t; window.go('admin'); };
window.adminTabsHtml = function() {
  const tabs = [['users', '👥 Utilisateurs'], ['audit', '🧾 Journal d’audit'], ['compliance', '🛡 Conformité'], ['handling', '📋 Traitement des dossiers']];
  return `<div class="tabs" role="tablist">${tabs.map(t => `<button role="tab" class="tabbtn${window._adminTab === t[0] ? ' on' : ''}" data-t="${t[0]}" onclick="window.setAdminTab(this.dataset.t)">${t[1]}</button>`).join('')}</div>`;
};
window.adminAfter = function() {
  if (window._adminTab === 'audit') window.loadAudit();
  if (window._adminTab === 'compliance') window.loadCompliance();
  if (window._adminTab === 'handling') window.loadHandling();
};

