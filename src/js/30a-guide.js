// ---------- welcome guide (popup opened from the account menu) ----------
window.GUIDE_ROWS = [["Tableau de bord", "Dashboard overview", "لوحة القيادة"], ["Il résume votre activité : incidents, montants restants et points à traiter. Cliquez sur LiliaTrust Pro, en haut du menu, pour y revenir à tout moment.", "It summarises your activity: incidents, remaining amounts and items to handle. Click LiliaTrust Pro, at the top of the menu, to come back at any time.", "يلخّص نشاطك: الحوادث والمبالغ المتبقية والمهام المطلوب معالجتها. انقر على LiliaTrust Pro في أعلى القائمة للعودة إليه في أي وقت."], ["Recherche d’un client", "Finding a client", "البحث عن عميل"], ["Tapez un nom, un RC/CNE, un ICE, un CIN ou un téléphone dans la barre du haut pour retrouver un client et ouvrir sa fiche.", "Type a name, RC/CNE, ICE, CIN or phone number in the top bar to find a client and open the record.", "اكتب اسماً أو رقم السجل التجاري/البطاقة الوطنية أو ICE أو رقم الهاتف في شريط البحث العلوي للعثور على عميل وفتح ملفه."], ["Vérifier avant de livrer", "Check before you deliver", "التحقق قبل التسليم"], ["Avant de livrer ou d’accorder un délai de paiement, vérifiez un chèque ou une entreprise (KYC). Un chèque rejeté crée automatiquement un incident confirmé dans le réseau.", "Before delivering or granting payment terms, check a cheque or a company (KYC). A rejected cheque automatically creates a confirmed incident in the network.", "قبل التسليم أو منح أجل للدفع، تحقّق من شيك أو من شركة (KYC). الشيك المرفوض ينشئ تلقائياً حادثاً مؤكداً في الشبكة."], ["Déclarer un incident", "Declaring an incident", "التصريح بحادث"], ["Dans Incidents, déclarez un impayé ou un risque client et joignez vos justificatifs. L’équipe LiliaTrust contrôle puis confirme la déclaration.", "In Incidents, declare an unpaid amount or a client risk and attach your supporting documents. The LiliaTrust team reviews then confirms the declaration.", "في قسم الحوادث، صرّح بمبلغ غير مدفوع أو بخطر مرتبط بعميل وأرفق المستندات الداعمة. يراجع فريق LiliaTrust التصريح ثم يؤكده."], ["Suivre les incidents", "Following incidents", "متابعة الحوادث"], ["Dans Incidents, filtrez et consultez les déclarations du réseau. Une fois un dossier attribué à une société, vous pouvez faire évoluer son statut.", "In Incidents, filter and review the network declarations. Once a ticket is assigned to a firm, you can move its status forward.", "في قسم الحوادث، رشّح تصريحات الشبكة واطّلع عليها. وبعد إسناد الملف إلى شركة يمكنك تغيير حالته."], ["Juridique et Recouvrement", "Legal and Collections", "القانوني والتحصيل"], ["Ces dossiers sont ouverts par un administrateur ou un partenaire. Le premier administrateur ou agent qui prend un dossier en charge le traite, puis peut l’attribuer à une société.", "These tickets are opened by an administrator or a partner. The first administrator or agent who takes a ticket handles it, and can then assign it to a firm.", "يفتح هذه الملفات مسؤول أو شريك. ويعالج الملف أول مسؤول أو وكيل يتولّاه، ويمكنه بعد ذلك إسناده إلى شركة."], ["Dossier juridique ou recouvrement", "Legal or collections ticket", "ملف قانوني أو تحصيل"], ["Depuis la fiche d’un client concerné par votre incident, demandez l’ouverture d’un dossier juridique ou de recouvrement. L’équipe le prend en charge et vous êtes notifié des évolutions.", "From the record of a client concerned by your incident, request a legal or collections ticket. The team handles it and you are notified of progress.", "من ملف العميل المعني بحادثك، اطلب فتح ملف قانوني أو ملف تحصيل. يتولى الفريق معالجته ويصلك إشعار بكل تطور."], ["Facturation", "Billing", "الفوترة"], ["Définissez les tarifs, suivez les relevés mensuels de chaque partenaire et émettez les factures depuis le tableau de bord et l’administration.", "Set the rates, follow each partner’s monthly statements and issue invoices from the dashboard and the administration.", "حدّد التعرفة وتابع الكشوف الشهرية لكل شريك وأصدر الفواتير من لوحة القيادة وقسم الإدارة."], ["Consultez votre relevé du mois sur le tableau de bord, déclarez un paiement et téléchargez vos factures.", "See this month’s statement on the dashboard, declare a payment and download your invoices.", "اطّلع على كشف الشهر في لوحة القيادة، وصرّح بدفعة وحمّل فواتيرك."], ["Administration", "Administration", "الإدارة"], ["Créez et désactivez les comptes, consultez le journal d’audit, gérez la conformité (mentions légales, conservation des données) et, dans « Traitement des dossiers », suivez le SLA, réglez les délais et l’attribution automatique des dossiers.", "Create and deactivate accounts, read the audit log, manage compliance (legal notice, data retention) and, in “Case handling”, follow the SLA, set the deadlines and the automatic assignment of cases.", "أنشئ الحسابات وعطّلها، واطّلع على سجل التدقيق، وأدر الامتثال (الإشعار القانوني ومدة الاحتفاظ بالبيانات)، وفي «معالجة الملفات» تابع اتفاقية مستوى الخدمة (SLA) وحدّد الآجال والإسناد الآلي للملفات."], ["Notifications", "Notifications", "الإشعارات"], ["La cloche vous prévient des événements importants : nouvel incident, changement de statut, dossier attribué, paiement déclaré.", "The bell tells you about important events: new incident, status change, ticket assigned, payment declared.", "يخبرك الجرس بالأحداث المهمة: حادث جديد، تغيير الحالة، إسناد ملف، تصريح بدفعة."], ["Compte et préférences", "Account and preferences", "الحساب والتفضيلات"], ["Dans le menu de votre nom : changez votre mot de passe (10 caractères minimum), la langue (FR, EN, AR) et le thème clair ou sombre.", "In your name menu: change your password (10 characters minimum), the language (FR, EN, AR) and the light or dark theme.", "من قائمة اسمك: غيّر كلمة المرور (10 أحرف على الأقل) واللغة (FR وEN وAR) والمظهر الفاتح أو الداكن."], ["Votre activité", "Your activity", "نشاطك"], ["Renseignez votre site web, vos contacts et votre logo dans Mon compte : ils apparaissent dans l’annuaire des partenaires du réseau.", "Add your website, contacts and logo in My account: they appear in the network partner directory.", "أضف موقعك الإلكتروني وبيانات الاتصال وشعارك في حسابي: تظهر في دليل شركاء الشبكة."], ["Confidentialité et sécurité", "Confidentiality and security", "السرية والأمان"], ["Les informations sur les clients sont confidentielles et réservées à un usage professionnel. Ne partagez jamais votre mot de passe et déconnectez-vous sur un poste partagé.", "Client information is confidential and for professional use only. Never share your password and sign out on a shared computer.", "معلومات العملاء سرّية ومخصصة للاستعمال المهني فقط. لا تشارك كلمة المرور أبداً وسجّل الخروج عند استعمال جهاز مشترك."], ["Guide d’accueil", "Welcome guide", "دليل البدء"], ["Bienvenue sur LiliaTrust Pro. Voici l’essentiel pour bien démarrer.", "Welcome to LiliaTrust Pro. Here is what you need to get started.", "مرحباً بكم في LiliaTrust Pro. إليكم الأساسيات للبدء."], ["Vous pouvez rouvrir ce guide à tout moment depuis le menu de votre compte.", "You can reopen this guide at any time from your account menu.", "يمكنك إعادة فتح هذا الدليل في أي وقت من قائمة حسابك."], ["Mode sombre", "Dark mode", "الوضع الداكن"], ["Ouvrir la fiche client", "Open the client record", "فتح ملف العميل"], ["Fiche client introuvable.", "Client record not found.", "ملف العميل غير موجود."], ["Contact us", "Contact us", "اتصل بنا"], ["Déconnexion", "Sign out", "تسجيل الخروج"]];
window.GUIDE = [
 {
  "id": "dash",
  "roles": [
   "ADMIN",
   "PARTNER",
   "AGENT"
  ],
  "ic": "◈",
  "t": "Tableau de bord",
  "x": "Il résume votre activité : incidents, montants restants et points à traiter. Cliquez sur LiliaTrust Pro, en haut du menu, pour y revenir à tout moment."
 },
 {
  "id": "search",
  "roles": [
   "ADMIN",
   "PARTNER",
   "AGENT"
  ],
  "ic": "🔎",
  "t": "Recherche d’un client",
  "x": "Tapez un nom, un RC/CNE, un ICE, un CIN ou un téléphone dans la barre du haut pour retrouver un client et ouvrir sa fiche."
 },
 {
  "id": "verif",
  "roles": [
   "ADMIN",
   "PARTNER"
  ],
  "ic": "✓",
  "t": "Vérifier avant de livrer",
  "x": "Avant de livrer ou d’accorder un délai de paiement, vérifiez un chèque ou une entreprise (KYC). Un chèque rejeté crée automatiquement un incident confirmé dans le réseau."
 },
 {
  "id": "inc",
  "roles": [
   "ADMIN",
   "PARTNER"
  ],
  "ic": "⚑",
  "t": "Déclarer un incident",
  "x": "Dans Incidents, déclarez un impayé ou un risque client et joignez vos justificatifs. L’équipe LiliaTrust contrôle puis confirme la déclaration."
 },
 {
  "id": "inc-g",
  "roles": [
   "AGENT"
  ],
  "ic": "⚑",
  "t": "Suivre les incidents",
  "x": "Dans Incidents, filtrez et consultez les déclarations du réseau. Une fois un dossier attribué à une société, vous pouvez faire évoluer son statut."
 },
 {
  "id": "tick-s",
  "roles": [
   "ADMIN",
   "AGENT"
  ],
  "ic": "⚖",
  "t": "Juridique et Recouvrement",
  "x": "Ces dossiers sont ouverts par un administrateur ou un partenaire. Le premier administrateur ou agent qui prend un dossier en charge le traite, puis peut l’attribuer à une société."
 },
 {
  "id": "tick-p",
  "roles": [
   "PARTNER"
  ],
  "ic": "⚖",
  "t": "Dossier juridique ou recouvrement",
  "x": "Depuis la fiche d’un client concerné par votre incident, demandez l’ouverture d’un dossier juridique ou de recouvrement. L’équipe le prend en charge et vous êtes notifié des évolutions."
 },
 {
  "id": "bill-a",
  "roles": [
   "ADMIN"
  ],
  "ic": "▤",
  "t": "Facturation",
  "x": "Définissez les tarifs, suivez les relevés mensuels de chaque partenaire et émettez les factures depuis le tableau de bord et l’administration."
 },
 {
  "id": "bill-p",
  "roles": [
   "PARTNER"
  ],
  "ic": "▤",
  "t": "Facturation",
  "x": "Consultez votre relevé du mois sur le tableau de bord, déclarez un paiement et téléchargez vos factures."
 },
 {
  "id": "admin",
  "roles": [
   "ADMIN"
  ],
  "ic": "⚙",
  "t": "Administration",
  "x": "Créez et désactivez les comptes, consultez le journal d’audit, gérez la conformité (mentions légales, conservation des données) et, dans « Traitement des dossiers », suivez le SLA, réglez les délais et l’attribution automatique des dossiers."
 },
 {
  "id": "notif",
  "roles": [
   "ADMIN",
   "PARTNER",
   "AGENT"
  ],
  "ic": "🔔",
  "t": "Notifications",
  "x": "La cloche vous prévient des événements importants : nouvel incident, changement de statut, dossier attribué, paiement déclaré."
 },
 {
  "id": "acct",
  "roles": [
   "ADMIN",
   "PARTNER",
   "AGENT"
  ],
  "ic": "👤",
  "t": "Compte et préférences",
  "x": "Dans le menu de votre nom : changez votre mot de passe (10 caractères minimum), la langue (FR, EN, AR) et le thème clair ou sombre."
 },
 {
  "id": "act-p",
  "roles": [
   "PARTNER"
  ],
  "ic": "🏢",
  "t": "Votre activité",
  "x": "Renseignez votre site web, vos contacts et votre logo dans Mon compte : ils apparaissent dans l’annuaire des partenaires du réseau."
 },
 {
  "id": "conf",
  "roles": [
   "ADMIN",
   "PARTNER",
   "AGENT"
  ],
  "ic": "🔒",
  "t": "Confidentialité et sécurité",
  "x": "Les informations sur les clients sont confidentielles et réservées à un usage professionnel. Ne partagez jamais votre mot de passe et déconnectez-vous sur un poste partagé."
 }
];
window.openGuide = function() {
  const u = window.currentUser; if (!u) return;
  const role = String(u.role || '').toUpperCase();
  const steps = window.GUIDE.filter(s => s.roles.includes(role));
  window.openModal('Guide d’accueil', `
    <p class="gintro">Bienvenue sur LiliaTrust Pro. Voici l’essentiel pour bien démarrer. <span class="badge o" data-notr>${esc(role)}</span></p>
    ${steps.map(s => `<div class="gstep"><span class="gi" aria-hidden="true">${s.ic}</span><div><b>${esc(s.t)}</b><p>${esc(s.x)}</p></div></div>`).join('')}
    <p class="note" style="margin-top:12px">Vous pouvez rouvrir ce guide à tout moment depuis le menu de votre compte.</p>`);
};
