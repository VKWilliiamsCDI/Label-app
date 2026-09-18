import { PRODUCTS, Product, ProductType, TYPE_LABEL } from '@/data/products';

export const NUT = ['N', 'P', 'K', 'Ca', 'Mg', 'S', 'Fe', 'Mn', 'Zn', 'Cu', 'B', 'Si', 'Mo'] as const;
export const NPFI = ['humic', 'fulvic', 'molasses', 'seaweed', 'polyol'] as const;
export type NutKey = (typeof NUT)[number];
export type NpfiKey = (typeof NPFI)[number];
export type Key = NutKey | NpfiKey;
export const KEYS: Key[] = [...NUT, ...NPFI];

export const NUT_LABEL: Record<NutKey, string> = { N: 'N', P: 'P₂O₅', K: 'K₂O', Ca: 'Ca', Mg: 'Mg', S: 'S', Fe: 'Fe', Mn: 'Mn', Zn: 'Zn', Cu: 'Cu', B: 'B', Si: 'Si', Mo: 'Mo' };
export const NPFI_LABEL: Record<NpfiKey, string> = { humic: 'Humic', fulvic: 'Fulvic', molasses: 'Molasses', seaweed: 'Seaweed', polyol: 'Surfactant/polyol' };
export const keyLabel = (k: Key) => (NUT_LABEL as Record<string, string>)[k] ?? (NPFI_LABEL as Record<string, string>)[k];

/** A competitor product as entered by the rep. Percent values, same units as Product. */
export interface Competitor {
  name: string; wt: number | null; rate: number; // rate = fl oz / 1,000 ft²
  N: number; P: number; K: number; Ca: number; Mg: number; S: number; Fe: number; Mn: number; Zn: number; Cu: number; B: number; Si: number; Mo: number;
  humic: number; fulvic: number; molasses: number; seaweed: number; polyol: number;
  srn: boolean; thio: boolean; acetate: boolean; wet: boolean; chelate: string; tnoOnly: boolean;
}
export const emptyCompetitor = (): Competitor => ({
  name: '', wt: null, rate: 6, N: 0, P: 0, K: 0, Ca: 0, Mg: 0, S: 0, Fe: 0, Mn: 0, Zn: 0, Cu: 0, B: 0, Si: 0, Mo: 0,
  humic: 0, fulvic: 0, molasses: 0, seaweed: 0, polyol: 0, srn: false, thio: false, acetate: false, wet: false, chelate: '', tnoOnly: false,
});

const W: Record<Key, number> = { N: 1, P: 1, K: 1, Ca: .9, Mg: .9, S: .8, Fe: 1.1, Mn: 1, Zn: .8, Cu: .6, B: .6, Si: 1, Mo: .3, humic: 1, fulvic: .5, molasses: .7, seaweed: .9, polyol: 1.4 };

const NEAR: Record<string, ProductType[]> = {
  nitrogen: ['n-k', 'n-iron', 'npk'], 'n-k': ['nitrogen', 'npk', 'potassium'], 'n-iron': ['nitrogen', 'iron', 'micro'],
  npk: ['npk-micro', 'n-k', 'starter', 'ornamental'], 'npk-micro': ['npk', 'n-k', 'ornamental', 'micro'],
  starter: ['pk', 'npk', 'ornamental'], pk: ['starter', 'potassium', 'npk'], potassium: ['n-k', 'pk'],
  micro: ['n-iron', 'iron', 'biostim'], iron: ['micro', 'n-iron'], calcium: ['micro'], silica: ['potassium', 'humic'],
  humic: ['carbon-biostim', 'biostim'], 'carbon-biostim': ['humic', 'biostim'], biostim: ['humic', 'carbon-biostim', 'starter'],
  ornamental: ['npk', 'npk-micro', 'starter'], 'wetting-agent': [],
};

export function classify(c: Competitor): ProductType {
  const macro = c.N + c.P + c.K, micro = c.Fe + c.Mn + c.Zn + c.Cu + c.B + c.Mo, bio = c.humic + c.fulvic + c.molasses + c.seaweed;
  const tot = macro + micro + c.Ca + c.Mg + c.S + c.Si;
  if (c.wet || c.polyol > 0) return 'wetting-agent';
  if (tot === 0) { if (c.molasses >= 20) return 'carbon-biostim'; if (c.humic > 0 || c.seaweed > 0 || c.fulvic > 0) return 'humic'; return 'biostim'; }
  if (macro <= 6 && micro < 1 && bio >= 3) return 'biostim';
  if (c.Si >= 1) return 'silica';
  if (c.Ca >= 3 && c.Ca >= Math.max(c.N, c.P, c.K) * 0.8) return 'calcium';
  if (macro === 0 && c.Fe >= 4 && c.Mn + c.Zn + c.Cu < 1) return 'iron';
  if (macro === 0) return 'micro';
  if (c.N >= 20 && c.P + c.K <= 3 && c.Fe < 2) return 'nitrogen';
  if (c.N >= 8 && c.Fe >= 3 && c.P + c.K <= 3) return 'n-iron';
  if (c.P >= 10 && c.N <= 6 && c.K <= 8) return 'starter';
  if (c.P >= 10 && c.K >= 10) return 'pk';
  if (c.K >= 8 && c.N <= 5 && c.P < c.K / 3) return 'potassium';
  if (c.N >= 8 && c.K >= 5 && c.P <= 1 && c.Fe < 1) return 'n-k';
  if (c.N > 0 && c.Fe + c.Mn + c.Zn > 0.2 && c.N <= 12) return 'npk-micro';
  if (c.N >= 8 && c.P <= 2 && c.K <= 8 && c.Fe < 2) return 'n-k';
  return 'npk';
}

export interface Scored { p: Product; s: number; shape: number; mag: number; ct: ProductType }

export function score(c: Competitor, p: Product): Scored {
  const ct = classify(c);
  let num = 0, na = 0, nb = 0, magSum = 0, magW = 0;
  for (const k of KEYS) {
    // a competitor that lists no carbon/biostim package is not penalized for CDI carrying one
    if ((NPFI as readonly string[]).includes(k) && !(c[k] > 0)) continue;
    const a = Math.sqrt(Math.max(0, c[k] || 0)), b = Math.sqrt(Math.max(0, p[k] || 0)), w = W[k];
    num += w * a * b; na += w * a * a; nb += w * b * b;
    if (a > 0 || b > 0) { const ww = w * Math.max(a, b); magSum += ww * (Math.min(a, b) / Math.max(a, b)); magW += ww; }
  }
  const shape = na && nb ? num / Math.sqrt(na * nb) : 0, mag = magW ? magSum / magW : 0;
  let s = 0.82 * (0.6 * shape + 0.4 * mag);
  if (p.type === ct) s += 0.1; else if ((NEAR[ct] || []).includes(p.type)) s += 0.04; else s -= 0.1;
  const psrn = p.n_srn > 0; if (c.N > 0) s += c.srn === psrn ? 0.04 : -0.04;
  if (c.thio && p.s_source === 'thiosulfate') s += 0.04;
  if (c.acetate && p.k_source === 'acetate') s += 0.04;
  if (c.chelate) {
    const fam = c.chelate.startsWith('gluco') ? 'glucoheptonate' : c.chelate.startsWith('EDTA') ? 'EDTA' : c.chelate.startsWith('cit') ? 'citrate' : c.chelate.startsWith('amino') ? 'organic-acid' : c.chelate.startsWith('sulf') ? 'sulfate' : '';
    if (fam && p.chelate.includes(fam)) s += 0.04;
  }
  if (ct === 'wetting-agent' && p.type !== 'wetting-agent') s = Math.min(s, 0.2);
  if (p.type === 'adjuvant') s = Math.min(s, 0.15);
  if (p.segment === 'ag') s -= 0.1; // Turf & Ornamental labels lead
  return { p, s: Math.max(0, Math.min(1, s)), shape, mag, ct };
}

/** Returns 1–4 matches. Ag products that duplicate a T&O label are excluded; the T&O twin is shown instead. Only liquid products are considered replacements. */
export function pickMatches(c: Competitor): { list: Scored[]; ct: ProductType; weak: boolean } {
  const pool = PRODUCTS.filter(p => !p.tno_equiv && (!c.tnoOnly || p.segment === 'tno') && p.form !== 'dry');
  const ranked = pool.map(p => score(c, p)).sort((a, b) => b.s - a.s);
  const top = ranked[0]?.s ?? 0; const out: Scored[] = [];
  for (const r of ranked) { if (out.length >= 4) break; if (out.length === 0 || (out.length < 2 && r.s >= 0.3) || (r.s >= 0.45 && r.s >= top * 0.72)) out.push(r); }
  return { list: out, ct: ranked[0]?.ct ?? classify(c), weak: top < 0.45 };
}

export const fmt = (v: number | null | undefined, d?: number) => {
  if (v == null || isNaN(v)) return '—';
  const n = +v; const dd = d != null ? d : n > 0 && n < 0.01 ? 4 : n < 1 ? 2 : 1;
  return n.toFixed(dd).replace(/(\.\d*?[1-9])0+$|\.0+$/, '$1') || '0';
};

export function reasons(c: Competitor, p: Product) {
  const plus: string[] = [], minus: string[] = [];
  const shared = KEYS.filter(k => c[k] > 0 && p[k] > 0), onlyC = KEYS.filter(k => c[k] > 0 && !(p[k] > 0)), onlyP = KEYS.filter(k => p[k] > 0 && !(c[k] > 0));
  if (shared.length) plus.push('Matches on ' + shared.slice(0, 6).map(k => `${keyLabel(k)} (${fmt(c[k])}% → ${fmt(p[k])}%)`).join(', ') + (shared.length > 6 ? '…' : ''));
  if (onlyP.length) plus.push('Also delivers ' + onlyP.slice(0, 5).map(k => `${fmt(p[k])}% ${keyLabel(k)}`).join(', ') + (onlyP.length > 5 ? '…' : '') + ' the competitor lacks');
  if (onlyC.length) minus.push('Does not supply ' + onlyC.slice(0, 5).map(k => `${keyLabel(k)} (competitor ${fmt(c[k])}%)`).join(', ') + (onlyC.length > 5 ? '…' : '') + ' — pair with another CDI product or tank-mix');
  if (c.N > 0) {
    if (p.n_srn > 0 && c.srn) plus.push(`Slow-release nitrogen on both (${p.name}: ${p.n_srn} units triazone SRN)`);
    else if (p.n_srn > 0 && !c.srn) plus.push(`Adds ${p.n_srn} units of slow-release triazone N the competitor does not claim`);
    else if (!p.n_srn && c.srn) minus.push('Competitor claims slow-release N; this product is quick-release');
  }
  if (p.chelate !== 'none') {
    const cf = c.chelate || '';
    if (cf && p.chelate.toLowerCase().includes((cf.split(' ')[0] ?? cf).toLowerCase())) plus.push(`Same chelation family: ${p.chelate}`);
    else if (cf) plus.push(`Chelation: ${p.chelate} (competitor: ${cf})`);
    else plus.push(`Micros chelated with ${p.chelate}`);
  }
  if (c.thio && p.s_source === 'thiosulfate') plus.push('Thiosulfate sulfur source, like the competitor');
  if (c.acetate && p.k_source === 'acetate') plus.push('Potassium acetate, like the competitor');
  if (!c.humic && !c.molasses && !c.seaweed && (p.humic || p.molasses || p.seaweed))
    plus.push('Carbon / biostimulant package included: ' + [p.humic ? `humic ${fmt(p.humic)}%` : '', p.molasses ? `molasses ${fmt(p.molasses)}%` : '', p.seaweed ? 'seaweed' : ''].filter(Boolean).join(', '));
  return { plus, minus };
}

/** Rate of CDI product (oz/1,000 ft²) that delivers the same lb of the competitor's lead nutrient. */
export function rateEquivalence(c: Competitor, p: Product): { k: Key; oz?: number; lbs?: number; assumed?: boolean; text: string } | null {
  const cw = c.wt || 10, assumed = !c.wt;
  const order: Key[] = ['N', 'K', 'P', 'Fe', 'Mn', 'Ca', 'Mg', 'S', 'Si', 'Zn', 'Cu', 'B', 'humic', 'polyol'];
  const k = order.find(k => c[k] > 0 && p[k] > 0); if (!k) return null;
  if (!p.wt) return { k, text: `${p.name} weight per gallon is TBD — rate equivalence unavailable.` };
  const lbs = c.rate / 128 * cw * c[k] / 100, oz = lbs / (p.wt * p[k] / 100) * 128;
  return { k, oz, lbs, assumed, text: `${fmt(c.rate)} oz/1,000 of the competitor delivers ${fmt(lbs, 3)} lb ${keyLabel(k)}/1,000 ft²${assumed ? ' (10 lb/gal assumed)' : ''}. Same load from ${p.name}: ${fmt(oz, 1)} oz/1,000 ft² — check that's inside its label range.` };
}

export const typeLabel = (t: ProductType) => TYPE_LABEL[t] ?? t;
