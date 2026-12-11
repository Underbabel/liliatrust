// KYC web search, free mode: reads a page's text with fixed rules (no AI).
// Fields: ICE, RC, capital, legal form, phone, creation year (+ company name, used only to confirm identity).
import { digits, nameMatch, nameScore, normIce, normRc, normText, type Fields, type KycQuery } from './compare.ts';

const NUM = String.raw`(?:n°|no|num(?:éro)?|:|-|–)?`;
const LEGAL_FORMS: [RegExp, string][] = [
  [/soci[ée]t[ée] [àa] responsabilit[ée] limit[ée]e [àa] associ[ée] unique|\bs\.?a\.?r\.?l\.?\s*[.-]?\s*a\.?u\.?\b/i, 'SARL AU'],
  [/soci[ée]t[ée] [àa] responsabilit[ée] limit[ée]e|\bs\.?a\.?r\.?l\b\.?/i, 'SARL'],
  [/soci[ée]t[ée] par actions simplifi[ée]e|\bs\.a\.s\.?\b|\bSAS\b/, 'SAS'],
  [/soci[ée]t[ée] en nom collectif|\bS\.?N\.?C\b/, 'SNC'],
  [/soci[ée]t[ée] anonyme|\bS\.A\.?(?=\s|$|,)|\bSA\b(?! ?R)/, 'SA'],
  [/entreprise individuelle|personne physique|auto[- ]entrepreneur/i, 'Personne physique'],
];

function firstMatch(text: string, res: RegExp[]): RegExpMatchArray | null {
  for (const re of res) { const m = text.match(re); if (m) return m; }
  return null;
}

// Window of the page that talks about the company: around the ICE, else around the RC, else around the name
export function companyWindow(text: string, q: KycQuery, size = 2500): string | null {
  const low = text.toLowerCase();
  const ice = normIce(q.ice);
  const at = (needle: string) => (needle ? low.indexOf(needle.toLowerCase()) : -1);
  let i = ice ? at(ice) : -1;
  if (i < 0 && ice) { // ICE written with spaces: 000 203 949 000 067
    const re = new RegExp(ice.split('').join('\\s?'));
    const m = re.exec(text); if (m) i = m.index;
  }
  const rcq = normRc(q.rc);
  if (i < 0 && rcq) {                    // "RC 206367", "Rc: 206.367", "Registre de commerce n° 206367"
    const re = new RegExp(String.raw`(?:\bR\.?\s?C\.?|registre (?:de|du) commerce|trade register)\s*(?:n°|no|:|-)?\s*0*` + rcq.split('').join('[.\\s]?') + String.raw`(?!\d)`, 'i');
    const m = re.exec(text); if (m) i = m.index;
  }
  if (i < 0 && q.name) {
    const line = bestNameLine(text, q.name);
    if (line) i = line.index;
  }
  if (i < 0) return null;
  const start = Math.max(0, i - Math.round(size * 0.45));
  return text.slice(start, start + size);
}

// Line of the page that best matches the company name, typos allowed ("Ice Magreb" finds "ICE MAGHREB SARL")
export function bestNameLine(text: string, name: string): { index: number; line: string } | null {
  let best: { index: number; line: string; score: number } | null = null, pos = 0;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line.length >= 2 && line.length <= 140) {
      // compare with the whole line and with its first part (lines like "ICE MAGHREB - Casablanca")
      const head = line.split(/\s[|–—-]\s|\s:\s|,\s/)[0];
      const sc = Math.max(nameScore(name, line), nameScore(name, head));
      if (sc >= 0.8 && (!best || sc > best.score)) best = { index: pos + raw.indexOf(line), line: head.length >= 2 ? head : line, score: sc };
    }
    pos += raw.length + 1;
  }
  return best;
}

export function extractFields(text: string, q: KycQuery, title = ''): { found: boolean; fields: Fields } {
  const win = companyWindow(text, q);
  if (!win) return { found: false, fields: {} };
  const f: Fields = {};

  // ICE: label + 15 digits (spaces allowed), else a bare 15-digit number starting with 00
  const ice = firstMatch(win, [
    new RegExp(String.raw`\bI\.?\s?C\.?\s?E\.?\s*${NUM}\s*((?:\d[\s.]?){14}\d)\b`, 'i'),
    /\b(00\d{13})\b/,
  ]);
  if (ice) { const d = digits(ice[1]); if (d.length === 15) f.ice = d; }

  // RC: label + number (+ city). "RC Afficher le RC" (hidden) gives nothing.
  const rc = win.match(new RegExp(
    String.raw`(?:\bR\.?\s?C\.?(?![a-z])|registre (?:de|du) commerce|trade register)\s*${NUM}\s*(\d[\d.\s]{0,9}\d|\d)(?:\s*[-–,/]?\s*([A-Za-zÀ-ÿ'][A-Za-zÀ-ÿ' -]{2,24}))?`, 'i'));
  if (rc) {
    const num = normRc(rc[1]);
    const city = (rc[2] || '').trim().split(/\s+(?=ICE|IF|CNSS|Capital|Forme|T[ée]l|Patente|Création)/i)[0].trim();
    if (num && num !== normIce(q.ice)) f.rc = city && !/^(ice|if|cnss)$/i.test(city) ? `${num} ${city}` : num;
    if (city) f.city = city;
  }

  // Capital: "Capital 400 000", "Capital social : 100.000,00 DH", "Capital: S.a.r.l. 850,000.00 DH"
  const cap = win.match(/\bcapital(?:\s+social)?\s*(?:de|:|-)?\s*((?:s\.?a\.?r\.?l\.?\s*(?:a\.?u\.?)?|s\.?a\.?)\s*)?(\d[\d\s.,]{1,20}\d)\s*(dhs|dh|mad|dirhams?)?\b/i);
  if (cap) f.capital = cap[2].trim() + (cap[3] ? ' ' + cap[3].toUpperCase() : '');

  // Legal form: labelled line first, then the form written next to the capital, then any known wording
  const lf = win.match(/forme\s+juridique\s*:?\s*([^\n|]{2,70})/i);
  const formSrc = lf ? lf[1] : cap && cap[1] ? cap[1] : win;
  for (const [re, label] of LEGAL_FORMS) { if (re.test(formSrc)) { f.legal_form = label; break; } }

  // Creation year
  const cr = win.match(/(?:ann[ée]e de cr[ée]ation|date de cr[ée]ation|cr[ée]ation|creation|cr[ée]{2}e? en|fond[ée]e? en|founded)\s*:?\s*(?:le\s*)?([0-3]?\d[\/.-][01]?\d[\/.-])?((?:18|19|20)\d{2})/i);
  if (cr) f.created = cr[2];

  // Phone: labelled first, else the first Moroccan number of the window
  const ph = firstMatch(win, [
    /(?:t[ée]l(?:[ée]phone)?|phone|fixe|standard|gsm|mobile|portable)\s*\.?\s*:?\s*((?:\+|00)?\s?(?:212)?[\s.()-]*0?[5-8](?:[\s.()-]?\d){8})/i,
    /((?:\+|00)\s?212[\s.()-]*0?[5-8](?:[\s.()-]?\d){8}|\b0[5-8](?:[\s.-]?\d){8}\b)/,
  ]);
  if (ph) f.phone = ph[1].replace(/\s+/g, ' ').trim();

  // Name: as written on the page (line matching the searched name, typos allowed), else the page title
  const t = title.split(/\s[|–—-]\s|\s:\s/)[0].trim();
  const hit = q.name ? bestNameLine(win, q.name) : null;
  if (hit) f.name = hit.line.slice(0, 120);
  else if (t && t.length <= 120 && (!q.name || nameMatch(q.name, t))) f.name = t;
  else if (t && t.length <= 120) f.name = t;           // another name: lets compare() see an ICE used by another company
  // Page that mentions the company only in passing (no identifier at all, name not matching) = not a record
  const identified = !!(f.ice || f.rc) || (!!q.name && nameMatch(q.name, f.name));
  return { found: identified, fields: f };
}
