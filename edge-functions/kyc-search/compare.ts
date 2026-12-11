// KYC web search: pure comparison logic (no network). Used by index.ts and by scripts/kyctest.mjs.
// One vote per website (domain): several pages of the same site count as ONE source.

export type FieldKey =
  | 'name' | 'ice' | 'rc' | 'legal_form' | 'capital' | 'address' | 'city'
  | 'phone' | 'activity' | 'created' | 'manager' | 'status';

export const FIELD_KEYS: FieldKey[] = [
  'name', 'ice', 'rc', 'legal_form', 'capital', 'address', 'city', 'phone', 'activity', 'created', 'manager', 'status',
];
// Fields the user types in the form: compared to what the sources say
export const INPUT_KEYS: FieldKey[] = ['name', 'ice', 'rc', 'phone', 'address', 'city'];

export type Fields = Partial<Record<FieldKey, string>>;
export interface SourceRecord { domain: string; url: string; found: boolean; fields: Fields; scraped?: boolean }
export interface KycQuery { name?: string; ice?: string; rc?: string; phone?: string; address?: string; city?: string }

export type FieldStatus = 'ok' | 'ko' | 'none' | 'single';
export interface FieldResult {
  key: FieldKey;
  input: string | null;          // what the user typed (null when the field is not in the form)
  value: string | null;          // value retained (most frequent among the sources)
  values: { value: string; count: number }[]; // distinct values, most frequent first (no site names)
  agree: number;                 // sources agreeing with the input (or with the retained value)
  disagree: number;              // sources contradicting it
  status: FieldStatus;           // ok = green tick, ko = red cross, single = only one source, none = no data
}
export type Verdict = 'exists' | 'probable' | 'not_found' | 'identity_conflict';
export interface KycResult {
  verdict: Verdict; score: number; sourceCount: number; consulted: number;
  conflictCount: number; fields: FieldResult[];
}

// ---------------------------------------------------------------- normalisation
export const digits = (s?: string | null) => String(s ?? '').replace(/\D+/g, '');
export const normText = (s?: string | null) =>
  String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9؀-ۿ]+/g, ' ').trim();

const LEGAL_WORDS = new Set([
  'sarl', 'sarlau', 'sa', 'sas', 'snc', 'au', 'ste', 'sste', 'societe', 'ets', 'etablissements', 'ltd', 'limited',
  'company', 'co', 'cie', 'et', 'de', 'des', 'du', 'la', 'le', 'les', 'l', 'd', 'maroc', 'morocco', 'scs', 'gie',
]);
const nameTokens = (s?: string | null) =>
  normText(s).split(' ').filter(t => t.length > 1 && !LEGAL_WORDS.has(t));

const jaccard = (a: string[], b: string[]) => {
  const A = new Set(a), B = new Set(b);
  if (!A.size || !B.size) return 0;
  let n = 0; for (const x of A) if (B.has(x)) n++;
  return n / (A.size + B.size - n);
};

export const normIce = (s?: string | null) => digits(s);
// "206367 Casablanca", "RC n° 206.367" -> "206367"
export const normRc = (s?: string | null) => { const m = String(s ?? '').replace(/[.\s](?=\d{3}\b)/g, '').match(/\d+/); return m ? m[0].replace(/^0+/, '') : ''; };
// +212 522-20 14 21, 00212522201421, 0522201421 -> 522201421 (9 national digits)
export const normPhone = (s?: string | null) => { const d = digits(s); return d.length >= 9 ? d.slice(-9) : d; };
// "400 000", "850,000.00 DH", "1 000 000,00 DHS" -> "400000"
export const normCapital = (s?: string | null) => {
  const t = String(s ?? '').trim().replace(/[.,]\d{1,2}(?=\s*(dh|dhs|mad|dirhams?)?\s*$)/i, '');
  return digits(t).replace(/^0+/, '');
};
export const normYear = (s?: string | null) => { const m = String(s ?? '').match(/\b(18|19|20)\d{2}\b/); return m ? m[0] : ''; };
export const normLegalForm = (s?: string | null) => {
  const n = normText(s).replace(/\b([a-z]) (?=[a-z]\b)/g, '$1'); // "s a r l a u" -> "sarlau"
  const t = ' ' + n.replace(/sarlau/g, 'sarl au') + ' ';
  if (/associe unique| sarl ?au |sarlau| au /.test(t) && /sarl|responsabilite|sarlau| au /.test(t)) return 'SARL AU';
  if (/responsabilite limitee| sarl /.test(t)) return 'SARL';
  if (/actions simplifiee| sas /.test(t)) return 'SAS';
  if (/nom collectif| snc /.test(t)) return 'SNC';
  if (/commandite/.test(t)) return 'SCS';
  if (/anonyme| sa /.test(t)) return 'SA';
  if (/personne physique|entreprise individuelle|auto entrepreneur|commercant/.test(t)) return 'EI';
  if (/groupement/.test(t)) return 'GIE';
  return n.toUpperCase();
};

const ADDRESS_STOP = new Set([
  'rue', 'bd', 'boulevard', 'av', 'ave', 'avenue', 'n', 'no', 'num', 'lot', 'lotiss', 'lotissement', 'imm', 'immeuble',
  'residence', 'res', 'appt', 'apt', 'etage', 'et', 'eme', 'er', 'de', 'du', 'des', 'la', 'le', 'les', 'l', 'd', 'el',
  'maroc', 'morocco', 'quartier', 'qrt', 'hay', 'zone', 'z', 'i', 'ind', 'industrielle', 'route', 'rte', 'km', 'bp', 'ex',
  'rdc', 'bureau', 'local', 'magasin', 'cplxe', 'complexe', 'entree', 'bloc',
]);
const addrTokens = (s?: string | null) => normText(s).split(' ').filter(t => t && !ADDRESS_STOP.has(t));
const PERSON_STOP = new Set(['m', 'mr', 'mme', 'mlle', 'monsieur', 'madame', 'dr', 'gerant', 'directeur', 'general', 'pdg']);
const personTokens = (s?: string | null) => normText(s).split(' ').filter(t => t.length > 1 && !PERSON_STOP.has(t));

// ---------------------------------------------------------------- per-field equality
export function same(key: FieldKey, a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  switch (key) {
    case 'ice': { const x = normIce(a), y = normIce(b); return !!x && x === y; }
    case 'rc': { const x = normRc(a), y = normRc(b); return !!x && x === y; }
    case 'phone': { const x = normPhone(a), y = normPhone(b); return x.length >= 8 && x === y; }
    case 'capital': { const x = normCapital(a), y = normCapital(b); return !!x && x === y; }
    case 'created': { const x = normYear(a), y = normYear(b); return !!x && x === y; }
    case 'legal_form': { const x = normLegalForm(a), y = normLegalForm(b); return !!x && x === y; }
    case 'name': return nameMatch(a, b);
    case 'manager': { const x = personTokens(a), y = personTokens(b); return jaccard(x, y) >= 0.5; }
    case 'city': { const x = normText(a), y = normText(b); return !!x && !!y && (x === y || x.includes(y) || y.includes(x)); }
    case 'address': {
      const x = addrTokens(a), y = addrTokens(b);
      if (!x.length || !y.length) return false;
      const B = new Set(y); const common = x.filter(t => B.has(t)).length;
      return jaccard(x, y) >= 0.4 || common >= 3;
    }
    case 'activity': return jaccard(normText(a).split(' ').filter(t => t.length > 3), normText(b).split(' ').filter(t => t.length > 3)) >= 0.25;
    case 'status': return normText(a) === normText(b);
  }
}
// Typo-tolerant name comparison: "Ice Magreb", "ICE-MAGHREB SARL", "Ste Ice Maghreb" all match "Ice Maghreb"
export function lev(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length; if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
// similarity 0..1 of two words (1 = identical); short words must be identical
export const wordSim = (a: string, b: string) => {
  if (a === b) return 1;
  if (Math.min(a.length, b.length) < 4) return 0;
  return 1 - lev(a, b) / Math.max(a.length, b.length);
};
const fuzzyHas = (set: string[], w: string) => set.some(x => wordSim(x, w) >= 0.8);
export function nameScore(a?: string | null, b?: string | null): number {
  const x = nameTokens(a), y = nameTokens(b);
  if (!x.length || !y.length) return 0;
  const jx = x.join(''), jy = y.join('');
  if (jx === jy) return 1;
  const whole = 1 - lev(jx, jy) / Math.max(jx.length, jy.length);   // "icemagreb" vs "icemaghreb" = 0.9
  const hit = x.filter(t => fuzzyHas(y, t)).length;                  // words found in the other name
  const tok = hit / (x.length + y.length - hit);
  return Math.max(whole, tok);
}
export function nameMatch(a?: string | null, b?: string | null): boolean {
  const x = nameTokens(a), y = nameTokens(b);
  if (!x.length || !y.length) return false;
  if (nameScore(a, b) >= 0.8) return true;
  const [s, l] = x.length <= y.length ? [x, y] : [y, x];
  return s.length >= 2 && s.every(t => fuzzyHas(l, t));             // "ice maghreb" inside "ice maghreb plv"
}

// ---------------------------------------------------------------- sources
// Keep one record per website: the most complete page of that site, scraped pages first
export function onePerDomain(sources: SourceRecord[]): SourceRecord[] {
  const by = new Map<string, SourceRecord>();
  const weight = (s: SourceRecord) => (s.found ? 100 : 0) + (s.scraped ? 10 : 0) + Object.values(s.fields || {}).filter(Boolean).length;
  for (const s of sources) {
    const d = (s.domain || '').toLowerCase().replace(/^www\./, '');
    if (!d) continue;
    const cur = by.get(d);
    if (!cur || weight(s) > weight(cur)) by.set(d, { ...s, domain: d });
  }
  return [...by.values()];
}

// Is this page about the company we are looking for?
export function relation(q: KycQuery, f: Fields): 'same' | 'conflict' | 'other' {
  const iceQ = normIce(q.ice), iceS = normIce(f.ice);
  const nameOk = nameMatch(q.name, f.name);
  if (iceQ && iceS) {
    if (iceQ !== iceS) return 'other'; // another company (possibly a namesake or another branch)
    // same ICE: it is the same company unless the page shows another name
    return f.name && q.name && !nameOk ? 'conflict' : 'same';
  }
  const rcQ = normRc(q.rc), rcS = normRc(f.rc);
  if (rcQ && rcS && rcQ === rcS) {
    const cityS = f.city || String(f.rc).replace(/^[^A-Za-zÀ-ÿ]+/, '').trim();   // "206367 Casablanca" -> Casablanca
    if (nameOk || same('city', q.city, cityS)) return 'same';
    // RC only (no name typed): same number in the same city, or no city on either side to contradict it
    if (!q.name && (!q.city || !cityS)) return 'same';
    return 'other';                                      // same number, another city's register
  }
  if (rcQ && rcS && rcQ !== rcS && nameOk && q.city && f.city && same('city', q.city, f.city)) return 'other'; // namesake
  if (nameOk) return 'same';
  return 'other';
}

const WEIGHT: Record<FieldKey, number> = {
  ice: 30, rc: 20, name: 20, address: 8, phone: 8, city: 4, legal_form: 3, capital: 2, created: 2, manager: 1, activity: 1, status: 1,
};

function group(key: FieldKey, vals: string[]) {
  const groups: { value: string; count: number }[] = [];
  for (const v of vals) {
    const g = groups.find(x => same(key, x.value, v) || normText(x.value) === normText(v));
    if (g) g.count++; else groups.push({ value: v, count: 1 });
  }
  return groups.sort((a, b) => b.count - a.count);
}

export function compare(q: KycQuery, raw: SourceRecord[], scoreKeys: FieldKey[] = FIELD_KEYS): KycResult {
  const all = onePerDomain(raw);
  const consulted = all.length;
  const found = all.filter(s => s.found && s.fields);
  const rel = found.map(s => ({ s, r: relation(q, s.fields) }));
  const sameS = rel.filter(x => x.r === 'same').map(x => x.s);
  const conflictCount = rel.filter(x => x.r === 'conflict').length;
  // When nothing matches but the ICE is used under another name, show what those sources say (red name, etc.)
  const basis = sameS.length ? sameS : rel.filter(x => x.r === 'conflict').map(x => x.s);

  const fields: FieldResult[] = FIELD_KEYS.map(key => {
    const input = INPUT_KEYS.includes(key) ? (String((q as Record<string, string | undefined>)[key] ?? '').trim() || null) : null;
    const vals = basis.map(s => (s.fields[key] || '').trim()).filter(Boolean);
    const values = group(key, vals);
    if (!vals.length) return { key, input, value: null, values: [], agree: 0, disagree: 0, status: 'none' as FieldStatus };
    if (input) {
      const agree = vals.filter(v => same(key, input, v)).length;
      const disagree = vals.length - agree;
      const status: FieldStatus = agree >= 1 && agree >= disagree ? 'ok' : 'ko';
      return { key, input, value: (values.find(g => same(key, input, g.value)) || values[0]).value, values, agree, disagree, status };
    }
    const top = values[0];
    const status: FieldStatus = values.length > 1 ? 'ko' : top.count >= 2 ? 'ok' : 'single';
    return { key, input, value: top.value, values, agree: top.count, disagree: vals.length - top.count, status };
  });

  let verdict: Verdict;
  if (conflictCount > 0 && sameS.length === 0) verdict = 'identity_conflict';
  else if (sameS.length >= 2) verdict = 'exists';
  else if (sameS.length === 1) verdict = 'probable';
  else verdict = 'not_found';

  let score = 0;
  if (verdict === 'exists' || verdict === 'probable') {
    let got = 0, tot = 0;
    for (const f of fields) {
      if (f.status === 'none' || !scoreKeys.includes(f.key)) continue;
      const w = WEIGHT[f.key]; tot += w;
      if (f.status === 'ok') got += w; else if (f.status === 'single') got += w * 0.6;
    }
    score = tot ? Math.round((got / tot) * 100) : 0;
    if (verdict === 'probable') score = Math.min(score, 60);
    if (conflictCount) score = Math.max(0, score - 25);
  }
  return { verdict, score, sourceCount: sameS.length, consulted, conflictCount, fields };
}

// ---------------------------------------------------------------- HTML -> text (for scraped pages)
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg|iframe|template)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/tr|\/h\d|\/dd|\/dt)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/[ \t\r\f\v]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{2,}/g, '\n').trim();
}
// Keep the part of a long page that talks about the company (around the ICE / RC / name)
export function focusText(text: string, q: KycQuery, max = 9000): string {
  if (text.length <= max) return text;
  const needles = [q.ice, normRc(q.rc), ...(nameTokens(q.name).slice(0, 2))].filter(Boolean).map(s => String(s).toLowerCase());
  const low = text.toLowerCase();
  let at = -1;
  for (const n of needles) { at = low.indexOf(n); if (at >= 0) break; }
  if (at < 0) return text.slice(0, max);
  const start = Math.max(0, at - Math.floor(max / 3));
  return text.slice(start, start + max);
}

// Extract the first JSON object of a model answer (tolerates ```json fences and text around)
export function parseJsonObject(s: string): any {
  const t = String(s || '').replace(/```(?:json)?/gi, '');
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('Réponse sans JSON');
  return JSON.parse(t.slice(a, b + 1));
}

// Only public http(s) host names may be fetched (no IP literals, no localhost / internal names)
export function isFetchableUrl(u: string): boolean {
  try {
    const x = new URL(u);
    if (x.protocol !== 'https:' && x.protocol !== 'http:') return false;
    const h = x.hostname.toLowerCase();
    if (!h.includes('.') || h.endsWith('.local') || h.endsWith('.internal') || h === 'localhost') return false;
    if (/^[\d.]+$/.test(h) || h.includes(':') || h.startsWith('[')) return false;
    if (x.port && !['80', '443'].includes(x.port)) return false;
    return true;
  } catch { return false; }
}
export const domainOf = (u: string) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };
