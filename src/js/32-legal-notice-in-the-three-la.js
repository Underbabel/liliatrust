// ---------- legal notice in the three languages ----------
window.legalHtml = function() {
  const s = window.S || {}, L = window.LANG;
  const t = { fr: ['à compléter', 'LiliaTrust', 'en cours d’obtention', 'contactez l’administrateur de la plateforme'],
              en: ['to be completed', 'LiliaTrust', 'being obtained', 'contact the platform administrator'],
              ar: ['يجب استكماله', 'LiliaTrust', 'قيد الحصول', 'تواصلوا مع مسؤول المنصة'] }[L];
  const v = (x, d) => esc(x && String(x).trim() ? x : (d || t[0]));
  const months = s.retention_months || 60;
  const addr = s.address ? esc(s.address) + (s.city ? ', ' + esc(s.city) : '') + (L === 'ar' ? '، المغرب' : (L === 'en' ? ', Morocco' : ', Maroc')) + '<br>' : '';
  const ids = [s.ice && 'ICE : ' + esc(s.ice), s.rc && 'RC : ' + esc(s.rc), s.if_fiscal && 'IF : ' + esc(s.if_fiscal), s.patente && (L === 'fr' ? 'Patente : ' : L === 'en' ? 'Business tax: ' : 'الباتيندا: ') + esc(s.patente)].filter(Boolean).join(' · ');
  const contact = [s.email && (L === 'fr' ? 'Email : ' : L === 'en' ? 'Email: ' : 'البريد: ') + esc(s.email), s.phone && (L === 'fr' ? 'Tél : ' : L === 'en' ? 'Tel: ' : 'الهاتف: ') + esc(s.phone)].filter(Boolean).join(' · ');
  const head = `<p><b>${v(s.legal_name, t[1])}</b> ${s.legal_form ? '(' + esc(s.legal_form) + ')' : ''}<br>${addr}${ids ? ids + '<br>' : ''}${contact}</p>`;
  const dpo = v(s.dpo_email || s.email, t[3]), cndp = v(s.cndp_receipt, t[2]);
  if (L === 'en') return `
    <h4>1. Publisher of the platform</h4>${head}
    <h4>2. Purpose of the processing</h4>
    <p>LiliaTrust is an inter-professional "Trust as a Service" platform for wholesalers and their partners. It makes it possible to verify cheques and clients (KYC), to declare and follow payment incidents, to manage legal and collection cases, and to invoice the service. Data is processed only for these purposes and for the security of the platform.</p>
    <h4>3. Data processed</h4>
    <p>Identity and contact details of users (name, email, phone, address); information about companies and third-party individuals declared by partners (company name, RC/CNE, ICE, IF, ID card, phone, address, bank account); payment incidents, amounts, supporting documents; audit log of the actions performed on the platform.</p>
    <h4>4. Legal framework: Law No. 09-08 and the CNDP</h4>
    <p>Processing complies with Law No. 09-08 on the protection of individuals with regard to the processing of personal data. CNDP declaration receipt: <b>${cndp}</b>. Recipients of the data are limited to authorized users of the platform (administrators, agents, partners concerned) and to the law firms or collection companies mandated on a case.</p>
    <h4>5. Retention period</h4>
    <p>The data of a client with no activity and whose incidents are all closed is anonymized after <b>${esc(months)} months</b>. The audit log is kept for ${esc(months)} months. Invoices are kept for the applicable legal period.</p>
    <h4>6. Your rights</h4>
    <p>Any person concerned has the right of access, rectification, objection (on legitimate grounds) and deletion, under the conditions of Law 09-08. To exercise them: <b>${dpo}</b>. A complaint may be addressed to the CNDP (www.cndp.ma).</p>
    <h4>7. Security and hosting</h4>
    <p>Named, role-based access, logging of actions, documents stored in a private space and encrypted in transit. The platform is hosted on a cloud infrastructure (Supabase).</p>
    <h4>8. User obligations</h4>
    <p>Users enter only accurate information that is useful for the purpose of the service and legitimately obtained; they respect the confidentiality of the data they consult and make no use of it outside the platform.</p>`;
  if (L === 'ar') return `
    <h4>1. ناشر المنصة</h4>${head}
    <h4>2. موضوع المعالجة وغاياتها</h4>
    <p>LiliaTrust منصة مهنية مشتركة لخدمة «الثقة كخدمة» موجهة لتجار الجملة وشركائهم. تتيح التحقق من الشيكات والعملاء (KYC)، والتصريح بحوادث الأداء ومتابعتها، وتدبير الملفات القانونية وملفات التحصيل، وفوترة الخدمة. لا تُعالج المعطيات إلا لهذه الغايات ولضمان أمن المنصة.</p>
    <h4>3. المعطيات المعالجة</h4>
    <p>هوية المستخدمين ومعطيات الاتصال بهم (الاسم، البريد الإلكتروني، الهاتف، العنوان)؛ معلومات عن شركات وأشخاص آخرين صرّح بها الشركاء (الاسم التجاري، RC/CNE، ICE، IF، بطاقة التعريف، الهاتف، العنوان، الحساب البنكي)؛ حوادث الأداء والمبالغ والمستندات الداعمة؛ سجل تدقيق للإجراءات المنجزة على المنصة.</p>
    <h4>4. الإطار القانوني: القانون رقم 09-08 واللجنة الوطنية CNDP</h4>
    <p>تتم المعالجة وفق القانون رقم 09-08 المتعلق بحماية الأشخاص الذاتيين تجاه معالجة المعطيات ذات الطابع الشخصي. وصل التصريح لدى اللجنة الوطنية CNDP: <b>${cndp}</b>. يقتصر المرسل إليهم على المستخدمين المرخص لهم بالمنصة (المسؤولون والوكلاء والشركاء المعنيون) وعلى المكاتب القانونية أو شركات التحصيل المكلفة بملف ما.</p>
    <h4>5. مدة الحفظ</h4>
    <p>تُخفى هوية العميل الذي لا نشاط له وأُغلقت جميع حوادثه بعد <b>${esc(months)} شهرًا</b>. يُحفظ سجل التدقيق لمدة ${esc(months)} شهرًا. تُحفظ الفواتير طوال المدة القانونية المعمول بها.</p>
    <h4>6. حقوقكم</h4>
    <p>لكل شخص معني الحق في الولوج والتصحيح والتعرض (لأسباب مشروعة) والحذف، وفق شروط القانون 09-08. لممارستها: <b>${dpo}</b>. يمكن توجيه شكاية إلى اللجنة الوطنية CNDP (www.cndp.ma).</p>
    <h4>7. الأمن والاستضافة</h4>
    <p>ولوج اسمي مراقَب حسب الدور، وتسجيل للإجراءات، ومستندات مخزنة في فضاء خاص ومشفرة أثناء النقل. تُستضاف المنصة على بنية سحابية (Supabase).</p>
    <h4>8. التزامات المستخدم</h4>
    <p>لا يُدخل المستخدم إلا معلومات صحيحة ومفيدة لغاية الخدمة ومحصَّلة بشكل مشروع؛ ويحترم سرية المعطيات التي يطلع عليها ولا يستعملها خارج المنصة.</p>`;
  return `
    <h4>1. Éditeur de la plateforme</h4>${head}
    <h4>2. Objet et finalités du traitement</h4>
    <p>LiliaTrust est une plateforme interprofessionnelle de « Trust as a Service » destinée aux grossistes et à leurs partenaires. Elle permet de vérifier des chèques et des clients (KYC), de déclarer et suivre des incidents de paiement, de gérer des dossiers juridiques et de recouvrement, et de facturer le service. Les données ne sont traitées que pour ces finalités et pour la sécurité de la plateforme.</p>
    <h4>3. Données traitées</h4>
    <p>Identité et coordonnées des utilisateurs (nom, email, téléphone, adresse) ; informations sur des entreprises et des personnes tierces déclarées par les partenaires (raison sociale, RC/CNE, ICE, IF, CIN, téléphone, adresse, RIB) ; incidents de paiement, montants, pièces justificatives ; journal d’audit des actions réalisées sur la plateforme.</p>
    <h4>4. Cadre légal : loi n° 09-08 et CNDP</h4>
    <p>Les traitements sont réalisés conformément à la loi n° 09-08 relative à la protection des personnes physiques à l’égard du traitement des données à caractère personnel. Récépissé de déclaration à la CNDP : <b>${cndp}</b>. Les destinataires des données sont limités aux utilisateurs habilités de la plateforme (administrateurs, agents, partenaires concernés) et aux cabinets ou sociétés de recouvrement mandatés sur un dossier.</p>
    <h4>5. Durée de conservation</h4>
    <p>Les données d’un client sans activité et dont tous les incidents sont clôturés sont anonymisées après <b>${esc(months)} mois</b>. Le journal d’audit est conservé ${esc(months)} mois. Les factures sont conservées pendant la durée légale applicable.</p>
    <h4>6. Vos droits</h4>
    <p>Toute personne concernée dispose d’un droit d’accès, de rectification, d’opposition (pour motifs légitimes) et de suppression, dans les conditions de la loi 09-08. Pour les exercer : <b>${dpo}</b>. Une réclamation peut être adressée à la CNDP (www.cndp.ma).</p>
    <h4>7. Sécurité et hébergement</h4>
    <p>Accès nominatif et contrôlé par rôle, journalisation des actions, pièces stockées dans un espace privé et chiffrées en transit. La plateforme est hébergée sur une infrastructure cloud (Supabase).</p>
    <h4>8. Obligations de l’utilisateur</h4>
    <p>L’utilisateur ne saisit que des informations exactes, utiles à la finalité du service et obtenues légitimement ; il respecte la confidentialité des données consultées et n’en fait aucun usage étranger à la plateforme.</p>`;
};
window.legalTitle = () => ({ fr: 'Mentions légales et confidentialité', en: 'Legal notice and privacy', ar: 'الإشعارات القانونية والخصوصية' })[window.LANG];


