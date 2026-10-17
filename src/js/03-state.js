// ---------- state ----------
window.currentUser = null;
window.stats = { cheq: 0, kyc: 0 };   // verification counters (verification section will be connected to APIs later)
window.D = {
  users: [], clients: [], cases: [], firms: [], audit: [], ticketStatus: [],
  ompic: [{ice:'002301100000041',rc:'184223',nom:'ZITOUN DISTRIBUTION',forme:'SARL',adresse:'Ain Sebaâ, Casablanca',crea:'2016-03-11',statut:'Active',dir:'Non disponible'}]
};
const sum = () => D.clients.flatMap(c => c.inc);
window.findInc = id => sum().find(i => i.uid === id);
// Juridique / Recouvrement (tickets, firms) are for ADMIN and AGENT only (also enforced by RLS)
window.isStaff = () => !!window.currentUser && (window.currentUser.role === 'ADMIN' || window.currentUser.role === 'AGENT');
window.isAdmin = () => !!window.currentUser && window.currentUser.role === 'ADMIN';
// Tickets are opened by ADMIN / PARTNER and handled by ADMIN / AGENT. First come, first served: an AGENT can take an
// unassigned ticket by assigning it to a firm, and from then on he is its owner (also enforced by RLS)
window.byAgent = c => !!c.firmId && c.assignedByRole === 'AGENT';
window.isOwner = c => !!window.currentUser && !!c.assignedById && c.assignedById === window.currentUser.id;
window.canEditCase = c => window.isAdmin() || (!!window.currentUser && window.currentUser.role === 'AGENT' && (!c.firmId || window.isOwner(c)));
// The owner can change the status at any time after the assignment
window.canChangeStatus = c => window.isAdmin() || (window.isOwner(c) && !!c.firmId);
// ADMIN, or the AGENT who has assigned HIS ticket (Juridique / Recouvrement) on the incident's client to a firm
window.canEditWorkflow = inc => {
  const u = window.currentUser;
  if (!u || !inc) return false;
  if (window.isAdmin()) return true;
  return u.role === 'AGENT' && D.cases.some(c => c.clientId === inc.clientId && c.assignedById === u.id && !!c.firmId);
};

window.INCIDENT_SUBS = {
  "Retards et défauts de paiement": ["Retard de 1 à 30 jours", "Retard de 31 à 90 jours", "Retard supérieur à 90 jours", "Facture échue et impayée", "Paiement partiel", "Promesse de paiement non respectée", "Refus explicite de payer"],
  "Chèques": ["Chèque rejeté", "Insuffisance totale de provision", "Compte clôturé signalé", "Opposition au paiement", "Chèque falsifié"],
  "LCN (Lettres de Change Normalisées)": ["LCN impayée à l'échéance", "Défaut de provision", "Refus d'acceptation"],
  "Virements et autres moyens de paiement": ["Virement rejeté ou retourné", "Virement promis mais non exécuté", "Prélèvement rejeté"],
  "Fraude et comportements suspects": ["Fausse identité ou entreprise fictive", "Document commercial falsifié", "Usurpation d'identité"],
  "Litiges commerciaux impactant le paiement": ["Facture contestée", "Marchandise non livrée ou incomplète", "Marchandise endommagée"],
  "Risques liés à la situation du client": ["Retards répétés", "Cessation d'activité signalée", "Insolvabilité ou liquidation"],
  "Recouvrement et procédures": ["Première relance sans réponse", "Mise en demeure envoyée", "Dossier transmis au recouvrement"]
};
window.ST = {
  Juridique: ['Nouveau','En analyse','Documents demandés','En cours','Résolu','Clôturé'],
  Recouvrement: ['Nouveau','Relance amiable','Négociation','Promesse de paiement','Paiement partiel','Payé','Escalade juridique','Échec / clôturé']
};
window.WF = [
  { v: 'Soumis',          cls: 'n' },
  { v: 'En vérification', cls: 'b' },
  { v: 'Confirmé',        cls: 'r' },
  { v: 'Régularisé',      cls: 'g' },
  { v: 'Rejeté',          cls: 'o' }
];
window.wfBadge = w => { const x = window.WF.find(s => s.v === w) || window.WF[0]; return `<span class="badge ${x.cls}">${x.v}</span>`; };
window.CASE_LABEL = {
  Juridique:    { title: 'Assistance Juridique', firm: 'cabinet juridique', firms: 'Cabinets juridiques', Firm: 'Cabinet juridique' },
  Recouvrement: { title: 'Recouvrement',         firm: 'société de recouvrement', firms: 'Sociétés de recouvrement', Firm: 'Société de recouvrement' }
};

