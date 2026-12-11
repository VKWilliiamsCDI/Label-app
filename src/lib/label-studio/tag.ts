/**
 * Specimen tag → label. A CDI specimen tag (the product's regulatory tag: name,
 * Guaranteed by, Lbs/Gal, the guaranteed analysis with its blank rows, Derived From,
 * the hazard line and the precautionary statements) is read line by line and turned
 * into label content. The tag is the source for everything it prints; directions and
 * application rates, which tags usually don't carry, come from the matching catalog
 * product's original label when there is one.
 *
 * Text is copied as printed (typos included) so compliance can compare it with the
 * tag. GHS pictograms are chosen from the hazard statements, since a tag's
 * pictograms are pictures, not text.
 */
import { PRODUCTS, type Product } from "@/data/products";
import { findProduct } from "./bulk";
import { contentForProduct } from "./stand-in";
import type { GaRow, LabelContent, Precautionary } from "./types";

export interface TagLine {
  /** cells separated by "\t" where the tag leaves a column gap */
  text: string;
  /** font size, pt */
  size: number;
}

export interface TagData {
  /** "Dyna Gold Cal Mag" */
  title: string;
  /** "7-0-0" */
  grade: string | null;
  /** "F910" — the number after Guaranteed by */
  code: string | null;
  lbsPerGal: number | null;
  rows: GaRow[];
  footnote: string | null;
  derivedFrom: string | null;
  nonPlantFood: GaRow[];
  nonPlantFoodDerivedFrom: string | null;
  notHazardous: boolean;
  signalWord: string | null;
  hazardStatements: string[];
  precautionary: Precautionary;
  directions: string | null;
  rates: string | null;
}

/** nutrient name words → symbol */
const SYMBOLS: [RegExp, string][] = [
  [/nitrogen/i, "N"],
  [/phosph/i, "P2O5"],
  [/potash|potassium/i, "K2O"],
  [/calcium/i, "Ca"],
  [/magnesium/i, "Mg"],
  [/sulfur|sulphur/i, "S"],
  [/boron/i, "B"],
  [/cobalt/i, "Co"],
  [/copper/i, "Cu"],
  [/iron/i, "Fe"],
  [/manganese/i, "Mn"],
  [/molybdenum/i, "Mo"],
  [/nickel/i, "Ni"],
  [/sodium/i, "Na"],
  [/zinc/i, "Zn"],
  [/chlorine/i, "Cl"],
  [/silicon|silica/i, "Si"],
];

const NUM = /^(\d+(?:\.\d+)?)\s*%?$/;
const tidy = (s: string) =>
  s
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;:])/g, "$1")
    .trim();

function nutrientOf(raw: string): { nutrient: string; symbol?: string; notMore: boolean } {
  const notMore = /not more than/i.test(raw);
  let name = raw.replace(/not more than:?/i, "").replace(/:\s*$/, "");
  // "(P2O5)", "(K2O)", and a dropped bracket as in "Copper Cu)"
  const sym = name.match(/\(?\s*([A-Z][a-z]?\d*(?:[A-Z][a-z]?\d*)*)\s*\)\s*$/);
  if (sym) name = name.slice(0, sym.index);
  name = tidy(name.replace(/[:(]+\s*$/, ""));
  const symbol = sym?.[1] ?? SYMBOLS.find(([re]) => re.test(name))?.[1];
  return { nutrient: name, ...(symbol ? { symbol } : {}), notMore };
}

/** The tag's sections, in the order they may appear after the analysis. */
const KEYS: { key: string; re: RegExp; keepLabel?: boolean }[] = [
  { key: "derived", re: /Derived From\s*:/i },
  { key: "npfDerived", re: /Non[- ]Plant Food (?:Ingredients? )?Derived From\s*:/i },
  { key: "nothaz", re: /Product is not classified as hazardous/i, keepLabel: true },
  { key: "signal", re: /\b(DANGER|WARNING|CAUTION)\b\s*:?/ },
  { key: "prev", re: /\bPrevention\s*:/i },
  { key: "resp", re: /\bResponse\s*:/i },
  { key: "eyes", re: /\bIf in eyes\s*:/i },
  { key: "swallow", re: /\bIf swallowed\s*:/i },
  { key: "skin", re: /\bIf on skin(?:\s*\(or hair\))?\s*:/i },
  { key: "inhale", re: /\bIf inhaled\s*:/i },
  { key: "stor", re: /\bStorage\s*:/i },
  { key: "disp", re: /\b(?:Container\s+)?Disposal\s*:/i },
  { key: "keep", re: /\bKeep (?:away from|out of (?:the )?reach of) children/i, keepLabel: true },
  { key: "dir", re: /\bDirections(?: for use)?\s*:/i },
  { key: "rates", re: /\bApplication rates?\s*:/i },
];

export function parseTag(lines: TagLine[]): TagData {
  const ls = lines.map((l) => ({ ...l, text: l.text.replace(/[–—]/g, "-") })).filter((l) => l.text);
  const sizes = ls.map((l) => l.size).sort((a, b) => a - b);
  const median = sizes[Math.floor(sizes.length / 2)] ?? 8;
  // title: the big lines at the top
  const titleLines: string[] = [];
  let i = 0;
  while (i < ls.length && (ls[i]?.size ?? 0) >= median * 1.5) titleLines.push(ls[i++]?.text ?? "");
  const title = tidy(titleLines.join(" ").replace(/\t/g, " "));

  const all = ls.map((l) => l.text).join("\n");
  const code = all.match(/Guaranteed by:?\s*\t?\s*([A-Z]?\d{2,}[A-Z0-9-]*)/i)?.[1] ?? null;
  const lbs = all.match(/Lbs\.?\s*\/\s*Gal\.?\s*:?\s*\t?\s*(\d+(?:\.\d+)?)/i)?.[1];
  const gaAt = ls.findIndex((l) => /GUARANTEED ANALYSIS/i.test(l.text));
  const grade =
    gaAt >= 0
      ? (ls[gaAt]?.text.match(/(\d+(?:\.\d+)?-\d+(?:\.\d+)?-\d+(?:\.\d+)?)/)?.[1] ?? null)
      : null;

  // ---- guaranteed analysis rows, up to Derived From / the hazard line ----
  const rows: GaRow[] = [];
  const nonPlantFood: GaRow[] = [];
  let parent: GaRow | null = null;
  let npf = false;
  let j = gaAt >= 0 ? gaAt + 1 : ls.length;
  for (; j < ls.length; j++) {
    const text = ls[j]?.text ?? "";
    if (
      KEYS.some(
        (k) => k.key !== "signal" && new RegExp(`^\\s*${k.re.source}`, k.re.flags).test(text),
      )
    )
      break;
    if (/^(also contains|non[- ]plant food)/i.test(text)) {
      npf = true;
      parent = null;
      continue;
    }
    if (/^\*/.test(text)) continue; // footnotes are read with the text below
    const cells = text
      .split("\t")
      .map((c) => c.trim())
      .filter(Boolean);
    if (!cells.length) continue;
    const first = cells[0]?.match(NUM);
    const last = cells.length > 1 ? cells[cells.length - 1]?.match(NUM) : null;
    if (first && cells.length > 1) {
      // indented sub-row: value first, then the form ("7.00  Nitrate Nitrogen")
      const pct = Number(first[1]);
      const form = tidy(cells.slice(1).join(" "));
      if (!pct || !parent) continue;
      const named =
        /^chelated$/i.test(form) && parent.nutrient
          ? `Chelated ${parent.nutrient}${parent.symbol ? ` (${parent.symbol})` : ""}`
          : form;
      (parent.children ??= []).push({ form: named, percent: pct });
    } else if (last) {
      const pct = Number(last[1]);
      const n = nutrientOf(cells.slice(0, -1).join(" "));
      if (!pct) {
        parent = null;
        continue;
      }
      const row: GaRow = {
        nutrient: n.nutrient,
        ...(n.symbol && !npf ? { symbol: n.symbol } : {}),
        percent: pct,
        ...(n.notMore ? { not_more_than: true } : {}),
      };
      (npf ? nonPlantFood : rows).push(row);
      parent = npf ? null : row;
    } else {
      // a name with its value left blank: not guaranteed
      parent = null;
    }
  }

  // ---- the text sections ----
  const rest = ls
    .slice(j)
    .map((l) => l.text.replace(/\t/g, " "))
    .join("\n");
  const flat = rest.replace(/\s*\n\s*/g, " ");
  const hits: { key: string; at: number; end: number; keepLabel: boolean }[] = [];
  for (const k of KEYS) {
    const re = new RegExp(k.re.source, k.re.flags.includes("g") ? k.re.flags : `${k.re.flags}g`);
    for (const m of flat.matchAll(re)) {
      const at = m.index ?? 0;
      // "Derived From" inside "Non-Plant Food ... Derived From" belongs to the longer key
      if (k.key === "derived" && /Plant Food (?:Ingredients? )?$/i.test(flat.slice(0, at)))
        continue;
      if (k.key === "signal" && hits.some((h) => h.key === "signal")) continue;
      hits.push({ key: k.key, at, end: at + m[0].length, keepLabel: !!k.keepLabel });
    }
  }
  hits.sort((a, b) => a.at - b.at);
  const sec: Record<string, string> = {};
  const footnotes: string[] = [];
  hits.forEach((h, n) => {
    const stop = hits[n + 1]?.at ?? flat.length;
    let body = flat.slice(h.keepLabel ? h.at : h.end, stop);
    // a footnote ("** 1.5% slowly available ...") can trail any section
    body = body.replace(/(^|\s)(\*{1,3}\s?[^*]+)$/, (_m, sp: string, note: string) => {
      if (h.key === "derived" || h.key === "npfDerived") footnotes.push(tidy(note));
      else return `${sp}${note}`;
      return "";
    });
    const t = tidy(body);
    if (t) sec[h.key] = sec[h.key] ? `${sec[h.key]} ${t}` : t;
  });
  const signalHit = hits.find((h) => h.key === "signal");
  const signalWord = signalHit
    ? flat.slice(signalHit.at, signalHit.end).replace(/[\s:]/g, "").toUpperCase()
    : null;
  const notHazardous = !!sec["nothaz"] && !signalWord;
  // the hazard statements sit between the signal word and Prevention
  const hazardStatements = (sec["signal"] ?? "")
    .split(/(?<=\.)\s+/)
    .map(tidy)
    .filter(Boolean);
  const response: NonNullable<Precautionary["response"]> = {};
  if (sec["resp"]) response.general = sec["resp"];
  if (sec["eyes"]) response.eyes = sec["eyes"];
  if (sec["swallow"]) response.ingestion = sec["swallow"];
  if (sec["skin"]) response.skin = sec["skin"];
  if (sec["inhale"]) response.inhalation = sec["inhale"];
  const precautionary: Precautionary = {
    ...(sec["prev"] ? { prevention: sec["prev"] } : {}),
    ...(Object.keys(response).length ? { response } : {}),
    ...(sec["stor"] ? { storage: sec["stor"] } : {}),
    ...(sec["disp"] ? { disposal: sec["disp"] } : {}),
    ...(sec["keep"] ? { other: sec["keep"] } : {}),
  };
  return {
    title,
    grade,
    code,
    lbsPerGal: lbs ? Number(lbs) : null,
    rows,
    footnote: footnotes.length ? footnotes.join(" ") : null,
    derivedFrom: sec["derived"] ?? null,
    nonPlantFood,
    nonPlantFoodDerivedFrom: sec["npfDerived"] ?? null,
    notHazardous,
    signalWord,
    hazardStatements,
    precautionary,
    directions: sec["dir"] ?? null,
    rates: sec["rates"] ?? null,
  };
}

/**
 * GHS pictograms for a set of hazard statements (OSHA HazCom 2012 / GHS rev. 3
 * classes), with the precedence rules: no exclamation mark beside the skull and
 * crossbones, nor for skin/eye irritation beside corrosion.
 */
export function pictogramsFor(statements: string[]): string[] {
  const text = statements.join(" ");
  const has = (re: RegExp) => re.test(text);
  const out = new Set<string>();
  if (has(/\bexplosive|explosion|mass explosion/i)) out.add("GHS01");
  if (has(/flammable|pyrophoric|self-heating|emits flammable/i)) out.add("GHS02");
  if (has(/intensify fire|oxidi[sz]er|cause fire or explosion; strong/i)) out.add("GHS03");
  if (has(/gas under pressure|refrigerated gas/i)) out.add("GHS04");
  if (has(/corrosive to metals|severe skin burns|serious eye damage/i)) out.add("GHS05");
  if (has(/fatal if (?!swallowed and enters)|toxic if (swallowed|in contact|inhaled)/i))
    out.add("GHS06");
  if (
    has(
      /cancer|genetic defects|fertility|unborn child|damage to organs|damage to (?:the )?\w+ (?:system|organs)|allergy or asthma|enters airways|breast-fed/i,
    )
  )
    out.add("GHS08");
  const irritation = /causes skin irritation|serious eye irritation|allergic skin reaction/i;
  const otherSeven = /harmful if|respiratory irritation|drowsiness or dizziness|ozone/i;
  if (has(otherSeven) || (has(irritation) && !out.has("GHS05"))) out.add("GHS07");
  if (out.has("GHS06")) out.delete("GHS07");
  if (has(/aquatic life/i)) out.add("GHS09");
  return [...out].sort();
}

const blankProduct = (id: string, brand: string, name: string, grade: string): Product =>
  ({
    id,
    brand,
    name,
    grade,
    type: "npk",
    segment: "ag",
    tno_equiv: null,
    wt: null,
    N: 0,
    P: 0,
    K: 0,
    Ca: 0,
    Mg: 0,
    S: 0,
    Fe: 0,
    Mn: 0,
    Zn: 0,
    Cu: 0,
    B: 0,
    Mo: 0,
    Si: 0,
    n_urea: 0,
    n_amm: 0,
    n_nitrate: 0,
    n_srn: 0,
    humic: 0,
    fulvic: 0,
    molasses: 0,
    seaweed: 0,
    amino: 0,
    polyol: 0,
    bacillus: 0,
    chelate: "",
    k_source: "",
    s_source: "",
    derived: "",
    desc: "",
    rates: "",
    src: "specimen tag",
  }) as Product;

/** catalog product for a tag title: "Dyna Gold Cal Mag", or the name alone if only one fits */
export function matchTagProduct(title: string): Product | null {
  const direct = findProduct(title).product;
  if (direct) return direct;
  const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const t = squash(title);
  const hits = PRODUCTS.filter(
    (p) =>
      t === squash(`${p.brand}${p.name}`) ||
      (t.endsWith(squash(p.name)) && t.startsWith(squash(p.brand))),
  );
  return hits.length === 1 ? (hits[0] as Product) : null;
}

export interface TagLabel {
  product: Product;
  /** the catalog product it matched, if any */
  matched: boolean;
  content: LabelContent;
  tag: TagData;
  /** what was read, for the builder's status line */
  summary: string;
  notes: string[];
}

export function labelFromTag(tag: TagData, fileName: string): TagLabel {
  const notes: string[] = [];
  const found = tag.title ? matchTagProduct(tag.title) : null;
  const brandGuess =
    PRODUCTS.map((p) => p.brand as string).find((b) =>
      tag.title.toLowerCase().startsWith(b.toLowerCase()),
    ) ?? "";
  const product =
    found ??
    blankProduct(
      `tag-${
        tag.title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "") || "product"
      }`,
      brandGuess || "Miscellaneous",
      tag.title.slice(brandGuess.length).trim() || tag.title || "Product",
      tag.grade ?? "",
    );
  if (!found)
    notes.push(`"${tag.title}" isn't in the catalog: the label is made from the tag alone.`);
  const base = contentForProduct(product);
  const ghs = pictogramsFor(tag.hazardStatements);
  if (tag.signalWord && !ghs.length)
    notes.push(
      "The tag has a signal word but no hazard statement that names a pictogram: check the SDS.",
    );
  if (ghs.length)
    notes.push(
      `Pictograms chosen from the tag's hazard statements (${ghs.join(", ")}): confirm against the SDS.`,
    );
  if (!tag.rows.length)
    notes.push("No guaranteed analysis rows with values were found on the tag.");
  const dirFromTag = tag.directions;
  const ratesFromTag = tag.rates ? [{ heading: "Application rates", body: tag.rates }] : [];
  if (
    found &&
    !dirFromTag &&
    !ratesFromTag.length &&
    (base.directions || base.application_rates.length)
  )
    notes.push("Directions and application rates come from the original label (the tag has none).");
  const content: LabelContent = {
    ...base,
    guaranteed_analysis: { rows: tag.rows, footnote: tag.footnote },
    derived_from: tag.derivedFrom ?? base.derived_from,
    non_plant_food: tag.nonPlantFood.length ? tag.nonPlantFood : base.non_plant_food,
    non_plant_food_derived_from: tag.nonPlantFoodDerivedFrom ?? base.non_plant_food_derived_from,
    weight_per_gallon_lbs: tag.lbsPerGal ?? base.weight_per_gallon_lbs,
    directions: dirFromTag ?? (found ? base.directions : null),
    use_notes: dirFromTag ? null : found ? base.use_notes : null,
    application_rates: ratesFromTag.length ? ratesFromTag : found ? base.application_rates : [],
    signal_word: tag.signalWord,
    not_hazardous: tag.notHazardous,
    hazard_statements: tag.hazardStatements,
    ghs_pictograms: ghs,
    precautionary: tag.precautionary,
    version: "draft",
    status: "draft",
    seeded_from: `specimen tag: ${fileName}`,
    review_notes: [
      base.review_notes,
      `Built from the specimen tag ${fileName}${tag.code ? ` (${tag.code})` : ""}.`,
    ]
      .filter(Boolean)
      .join(" "),
  };
  const gaCount = tag.rows.length + tag.rows.reduce((n, r) => n + (r.children?.length ?? 0), 0);
  const precCount = [
    tag.precautionary.prevention,
    ...Object.values(tag.precautionary.response ?? {}),
    tag.precautionary.storage,
    tag.precautionary.disposal,
    tag.precautionary.other,
  ].filter(Boolean).length;
  const summary = [
    found ? `Matched ${product.brand} ${product.name}` : `Read "${tag.title}"`,
    tag.grade ? `grade ${tag.grade}` : null,
    `${gaCount} analysis line${gaCount === 1 ? "" : "s"}`,
    tag.lbsPerGal ? `${tag.lbsPerGal} lb/gal` : null,
    tag.notHazardous
      ? "not hazardous"
      : tag.signalWord
        ? `${tag.signalWord}, ${tag.hazardStatements.length} hazard statement${tag.hazardStatements.length === 1 ? "" : "s"}`
        : null,
    `${precCount} precaution${precCount === 1 ? "" : "s"}`,
  ]
    .filter(Boolean)
    .join(" · ");
  return { product, matched: !!found, content, tag, summary, notes };
}
