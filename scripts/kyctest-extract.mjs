// Tests of the free-mode extraction rules (no network).  Run: node --experimental-strip-types scripts/kyctest-extract.mjs
import { extractFields, companyWindow } from '../edge-functions/kyc-search/extract.ts';
import { compare } from '../edge-functions/kyc-search/compare.ts';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra); } };
const q = { name: 'Ice Maghreb', ice: '000203949000067', rc: '206367', phone: '0522201421', city: 'Casablanca' };

console.log('== directory record, "label value" layout (pages jaunes style)');
const pj = `Ice Maghreb
zone ind. Lissasfa , cplxe Dali, entrée B Casablanca - Maroc
Plv à déploiement automatique
Informations administratives
- Forme juridique S.a.r.l.
- Capital 400 000
- Effectif de De 10 à 19 salariés
- Année de création 2009
- RC 206367 Casablanca
- ICE 000203949000067
Dirigeant
- M. Benjelloun Omar
Téléphone : 05 22 20 14 21`;
const a = extractFields(pj, q, 'Ice Maghreb - Casablanca');
ok('found', a.found);
ok('ICE', a.fields.ice === '000203949000067', a.fields.ice);
ok('RC with city', a.fields.rc === '206367 Casablanca', a.fields.rc);
ok('capital', a.fields.capital === '400 000', a.fields.capital);
ok('legal form', a.fields.legal_form === 'SARL', a.fields.legal_form);
ok('creation year', a.fields.created === '2009', a.fields.created);
ok('phone', a.fields.phone === '05 22 20 14 21', a.fields.phone);

console.log('== "Label: value" layout with form inside capital');
const kx = `Ice Maghreb
Zone indust Lissasfa , complexe Dali, entrée B, rdc 20190 Casablanca - Maroc
+212-522201421
+212-522201422
DÉTAILS DE L'ENTREPRISE
Effectif: entre 10 et 20
Chiffre D'affaires: de 1,000,000 à 5,000,000 Dh
Capital: S.a.r.l. 850,000.00 DH
Rc: 206367 Casablanca
Création: 2009
Ice: 000203949000067`;
const b = extractFields(kx, q, 'Ice Maghreb');
ok('ICE', b.fields.ice === '000203949000067');
ok('RC', b.fields.rc === '206367 Casablanca', b.fields.rc);
ok('capital with decimals', b.fields.capital === '850,000.00 DH', b.fields.capital);
ok('legal form from capital line', b.fields.legal_form === 'SARL', b.fields.legal_form);
ok('creation', b.fields.created === '2009');
ok('phone unlabelled +212', b.fields.phone === '+212-522201421', b.fields.phone);

console.log('== hidden identifiers (paid directory)');
const ch = `ICE MAGHREB
Adresse
RC Afficher le RC
ICE 0002... Afficher l'ICE
Forme juridique Société à Responsabilité Limitée à Associé Unique
Capital 100 000 DHS`;
const c = extractFields(ch, q, 'ICE MAGHREB - Charika.ma');
ok('found by name', c.found);
ok('no RC / ICE invented', !c.fields.rc && !c.fields.ice, JSON.stringify(c.fields));
ok('SARL AU', c.fields.legal_form === 'SARL AU', c.fields.legal_form);
ok('capital DHS', c.fields.capital === '100 000 DHS', c.fields.capital);

console.log('== listing page: only the block of our company is read');
const list = `Electra
bd Ahl Loghlam Casablanca Tél : 0522 11 22 33 RC 11111 Casablanca Capital 9 000 000 Création 1990
${'x '.repeat(1500)}
Ice Maghreb
RC 206367 Casablanca ICE 000203949000067 Création 2009 Tél : 0522201421`;
const d = extractFields(list, q, 'Annuaire Casablanca');
ok('window found', !!companyWindow(list, q));
ok('RC of our company, not the neighbour', d.fields.rc && d.fields.rc.startsWith('206367'), d.fields.rc);
ok('no neighbour capital', d.fields.capital !== '9 000 000', d.fields.capital);

console.log('== page that never mentions the company');
ok('not found', !extractFields('Bienvenue sur notre annuaire. RC 1234 Rabat', q, 'Annuaire').found);

console.log('== ICE with spaces, another name in title (usurped ICE)');
const e = extractFields('Atlas Négoce SARL\nICE : 000 203 949 000 067\nRC n° 88888 Rabat', { name: 'Ice Maghreb', ice: '000203949000067' }, 'Atlas Négoce SARL | Annuaire');
ok('ICE spaced', e.fields.ice === '000203949000067', e.fields.ice);
ok('name from title', e.fields.name === 'Atlas Négoce SARL', e.fields.name);
const r = compare({ name: 'Ice Maghreb', ice: '000203949000067' }, [{ domain: 'x.ma', url: 'u', found: e.found, fields: e.fields }]);
ok('verdict identity_conflict', r.verdict === 'identity_conflict', r.verdict);

console.log('== full chain: 2 sites -> exists, capital divergent');
const r2 = compare(q, [{ domain: 'a.ma', url: 'u1', ...a }, { domain: 'b.net', url: 'u2', ...b }]);
const F = k => r2.fields.find(x => x.key === k);
ok('exists', r2.verdict === 'exists' && r2.sourceCount === 2);
ok('ICE ok, RC ok, phone ok, year ok', ['ice', 'rc', 'phone', 'created'].every(k => F(k).status === 'ok'), JSON.stringify(r2.fields.map(x => [x.key, x.status])));
ok('legal form ok (2 agree)', F('legal_form').status === 'ok');
ok('capital red (400 000 vs 850 000)', F('capital').status === 'ko');

console.log('== RC only (no name, no ICE typed)');
const qr = { rc: '206367', city: 'Casablanca' };
const g1 = extractFields(pj, qr, 'Ice Maghreb - Casablanca');
ok('found by RC', g1.found && g1.fields.ice === '000203949000067' && g1.fields.capital === '400 000', JSON.stringify(g1));
const g2 = extractFields(kx, qr, 'Ice Maghreb');
ok('found by RC (Rc: layout)', g2.found && g2.fields.created === '2009');
const rr = compare(qr, [{ domain: 'a.ma', url: 'u1', ...g1 }, { domain: 'b.net', url: 'u2', ...g2 },
  { domain: 'c.ma', url: 'u3', found: true, fields: { rc: '206367 Rabat', ice: '001999999000011', name: 'Autre Société' } }]);
ok('exists with 2 sites, other city ignored', rr.verdict === 'exists' && rr.sourceCount === 2, rr.verdict + ' ' + rr.sourceCount);
ok('RC green', rr.fields.find(x => x.key === 'rc').status === 'ok');
ok('RC written with a dot', extractFields('Société X\nRC n° 206.367 Casablanca\nCapital 100 000 DH', qr, 'X').fields.capital === '100 000 DH');
ok('unrelated page not found', !extractFields('RC 999 Rabat Capital 5 000', qr, 'Y').found);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
