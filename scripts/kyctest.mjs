// Tests of the KYC comparison logic (no network).  Run: node --experimental-strip-types scripts/kyctest.mjs
import { compare, same, normRc, normPhone, normCapital, normLegalForm, nameMatch, isFetchableUrl, parseJsonObject, htmlToText } from '../edge-functions/kyc-search/compare.ts';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra); } };
const f = (r, k) => r.fields.find(x => x.key === k);

console.log('== normalisation');
ok('RC with city', normRc('206367 Casablanca') === '206367');
ok('RC with dots', normRc('RC n° 206.367') === '206367');
ok('phone +212', normPhone('+212-522201421') === normPhone('05 22 20 14 21'));
ok('phone 00212', normPhone('00212 661 76 11 39') === '661761139');
ok('capital decimals', normCapital('850,000.00 DH') === '850000' && normCapital('400 000') === '400000');
ok('capital DHS', normCapital('1 000 000,00 DHS') === '1000000');
ok('legal form SARL', normLegalForm('S.a.r.l.') === 'SARL' && normLegalForm('Société à Responsabilité Limitée') === 'SARL');
ok('legal form SARL AU', normLegalForm('Société à Responsabilité Limitée à Associé Unique') === 'SARL AU' && normLegalForm('SARL AU') === 'SARL AU');
ok('legal form SA / SNC', normLegalForm('Société Anonyme') === 'SA' && normLegalForm('Société en Nom Collectif') === 'SNC');
ok('name legal words ignored', nameMatch('ICE MAGHREB SARL', 'Ice Maghreb'));
ok('name accents', nameMatch('Société Générale Électrique', 'SOCIETE GENERALE ELECTRIQUE SA'));
ok('name different', !nameMatch('ICE NET', 'ICE MAGHREB'));
ok('name single-word subset rejected', !nameMatch('ICE', 'ICE AFRICA'));
ok('address overlap', same('address', 'Zone indust Lissasfa, complexe Dali, entrée B, rdc 20190 Casablanca', 'zone ind. Lissasfa , cplxe Dali, entrée B Casablanca'));
ok('address different', !same('address', '62 bd Ibn Tachfine Casablanca', '5 bd Abdellatif Ben Kaddour Casablanca'));

console.log('== real-world case: same company on 3 sites, capital differs on one');
const q = { name: 'Ice Maghreb', ice: '000203949000067', rc: '206367', phone: '0522201421', address: 'Zone industrielle Lissasfa complexe Dali Casablanca', city: 'Casablanca' };
const src = [
  { domain: 'telecontact.ma', url: 'https://www.telecontact.ma/annonceur/ice-maghreb/3149114/casablanca.php', found: true, scraped: true,
    fields: { name: 'Ice Maghreb', legal_form: 'S.a.r.l.', capital: '400 000', created: '2009', rc: '206367 Casablanca', ice: '000203949000067', address: 'zone ind. Lissasfa, cplxe Dali, entrée B', city: 'Casablanca', manager: 'M. Benjelloun Omar' } },
  { domain: 'kerix.net', url: 'https://www.kerix.net/fr/annuaire-entreprise/ice-maghreb', found: true,
    fields: { name: 'Ice Maghreb', capital: 'S.a.r.l. 850,000.00 DH', rc: '206367 Casablanca', created: '2009', ice: '000203949000067', phone: '+212-522201421', address: 'Zone indust Lissasfa, complexe Dali, entrée B, rdc 20190 Casablanca', city: 'Casablanca' } },
  { domain: 'www.kerix.net', url: 'https://www.kerix.net/en/annuaire-entreprise/ice-maghreb', found: true,
    fields: { name: 'ice maghreb', capital: '850,000.00 DH', ice: '000203949000067' } },          // same site: one vote only
  { domain: 'rekrute.com', url: 'https://www.rekrute.com/ice-maghreb-emploi-recrutement-2183.html', found: true,
    fields: { name: 'Ice Maghreb', activity: 'Agence pub / Marketing Direct', city: 'Casablanca' } },
  { domain: 'charika.ma', url: 'https://charika.ma/x', found: false, fields: {} },
];
const r = compare(q, src);
ok('verdict exists', r.verdict === 'exists', r.verdict);
ok('3 websites confirm (kerix counted once)', r.sourceCount === 3, r.sourceCount);
ok('4 websites consulted', r.consulted === 4, r.consulted);
ok('ICE green, 2 agree', f(r, 'ice').status === 'ok' && f(r, 'ice').agree === 2);
ok('RC green', f(r, 'rc').status === 'ok');
ok('phone green (1 source)', f(r, 'phone').status === 'ok' && f(r, 'phone').agree === 1);
ok('address green', f(r, 'address').status === 'ok', JSON.stringify(f(r, 'address')));
ok('legal form single source', f(r, 'legal_form').status === 'single');
ok('capital divergent -> red with 2 values', f(r, 'capital').status === 'ko' && f(r, 'capital').values.length === 2, JSON.stringify(f(r, 'capital')));
ok('creation year green (2 agree)', f(r, 'created').status === 'ok' && f(r, 'created').agree === 2);
ok('score high', r.score >= 70, r.score);
ok('no url / domain in field results', !JSON.stringify(r.fields).match(/kerix|telecontact|rekrute|https?:/));

console.log('== wrong phone typed');
const r2 = compare({ ...q, phone: '0661000000' }, src);
ok('phone red', f(r2, 'phone').status === 'ko' && f(r2, 'phone').disagree === 1);

console.log('== ICE used by another company (identity conflict)');
const r3 = compare({ name: 'Atlas Négoce', ice: '000203949000067', rc: '999999' }, src);
ok('verdict identity_conflict', r3.verdict === 'identity_conflict', r3.verdict);
ok('score 0', r3.score === 0);
ok('conflict: name red, ICE green', f(r3, 'name').status === 'ko' && f(r3, 'ice').status === 'ok', JSON.stringify([f(r3,'name'), f(r3,'ice')]));

console.log('== nothing found');
const r4 = compare({ name: 'Société Fantôme', ice: '001234567000089', rc: '1' }, [{ domain: 'telecontact.ma', url: 'https://t', found: false, fields: {} }]);
ok('verdict not_found', r4.verdict === 'not_found' && r4.score === 0);
ok('all fields none', r4.fields.every(x => x.status === 'none'));

console.log('== single source');
const r5 = compare(q, [src[0]]);
ok('verdict probable, score capped 60', r5.verdict === 'probable' && r5.score <= 60, r5.verdict + ' ' + r5.score);

console.log('== namesake with different ICE is ignored');
const r6 = compare(q, [...src, { domain: 'other.ma', url: 'https://other.ma/a', found: true, fields: { name: 'Ice Maghreb', ice: '001111111000011', city: 'Tanger' } }]);
ok('still 3 confirming websites', r6.sourceCount === 3);

console.log('== helpers');
ok('blocks localhost / IP / internal', !isFetchableUrl('http://localhost/x') && !isFetchableUrl('http://169.254.169.254/') && !isFetchableUrl('https://db.internal/x') && !isFetchableUrl('file:///etc/passwd') && !isFetchableUrl('https://a.ma:5432/'));
ok('allows public site', isFetchableUrl('https://www.telecontact.ma/annonceur/x.php'));
ok('json in fences', parseJsonObject('Voici:\n```json\n{"sources":[{"url":"u"}]}\n```').sources[0].url === 'u');
ok('html to text', htmlToText('<html><script>x=1</script><p>ICE&nbsp;: 0002</p><div>RC 1</div></html>') === 'ICE : 0002\nRC 1');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
