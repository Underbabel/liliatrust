// ---------- app mode: installed Android app / installed web app ----------
// The mobile app is meant for PARTNERS and ADMINS. AGENTS use the web platform.
// This is a convenience rule only: the real protection stays in the database (RLS), which is the same for web and app.
window.APP_ROLES = ['PARTNER', 'ADMIN'];
window.isAppMode = function() {
  const q = /[?&]app=1(&|$)/.test(location.search);
  try {
    if (q || (document.referrer && document.referrer.indexOf('android-app://') === 0)) sessionStorage.setItem('lt_app', '1');
    if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return true;
    return sessionStorage.getItem('lt_app') === '1';
  } catch (e) { return q; }
};
window.appRoleAllowed = role => !window.isAppMode() || window.APP_ROLES.indexOf(role) !== -1;
window.APP_ROWS = [
  ['Accès refusé : l’application mobile est réservée aux partenaires et aux administrateurs. Utilisez la plateforme web (app.liliatrust.com).',
   'Access denied: the mobile app is reserved for partners and administrators. Please use the web platform (app.liliatrust.com).',
   'تم رفض الوصول: تطبيق الجوّال مخصّص للشركاء والمسؤولين. استخدم المنصّة على الويب (app.liliatrust.com).'],
  ['📱 Installer l’application Android', '📱 Install the Android app', '📱 تثبيت تطبيق أندرويد']
];
