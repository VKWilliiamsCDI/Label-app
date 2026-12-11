/**
 * A CDI label or specimen tag → label content.
 *
 * Reads the text of one of CDI's own labels (tag-pdf.ts gives it in reading order:
 * columns left to right, each top to bottom) and follows its sections: product
 * information, application rates / crop recommendations, the guaranteed analysis
 * (sub-rows, chelated forms, not-more-than, blank rows skipped), Derived From, any
 * non-plant-food ingredients, directions for use, the signal word and hazard
 * statements, and every precautionary statement. Headings drawn as art instead of
 * text are inferred from the layout (a gap, then "Crop: Apply ..." lines are rates).
 * Conditions of sale, the address and the net-contents box are skipped: the new
 * label prints its own.
 *
 * Text is copied as printed (typos included) so compliance can compare it with the
 * source. GHS pictograms are chosen from the hazard statements, since a label's
 * pictograms are pictures, not text. Anything the source doesn't print (a tag has no
 * directions) comes from the matching catalog product when there is one.
 */
import { PRODUCTS, type Product } from "@/data/products";
import { findProduct } from "./bulk";
import { contentForProduct } from "./stand-in";
import type { GaRow, LabelContent, Precautionary } from "./types";

export interface TagLine {
  /** cells separated by "\t" where the source leaves a column gap */
  text: string;
  /** font size, pt */
  size: number;
  /** column on the page, left to right */
  col?: number;
  /** follows a clear vertical gap (a heading drawn as art, a new block) */
  gap?: boolean;
}

export interface TagData {
  /** "Dyna Gold Cal Mag" (a tag's title), or the label's display type joined */
  title: string;
  /** names the source calls itself by, best first, for the catalog match */
  nameHints: string[];
  /** display type under the name: "Complete Liquid Supplement" */
  subtitle: string | null;
  /** all the display type, top to bottom */
  display: string[];
  /** "7-0-0" */
  grade: string | null;
  /** "F910" — the registrant number after Guaranteed by / on the maker line */
  code: string | null;
  lbsPerGal: number | null;
  rows: GaRow[];
  footnote: string | null;
  derivedFrom: string | null;
  nonPlantFood: GaRow[];
  nonPlantFoodDerivedFrom: string | null;
  description: string | null;
  ratesList: { heading: string; body: string }[];
  directions: string | null;
  notHazardous: boolean;
  signalWord: string | null;
  hazardStatements: string[];
  precautionary: Precautionary;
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
const NUTRIENT_WORD =
  /\b(Nitrogen|Phosph\w*|Potash|Potassium|Calcium|Magnesium|Sulfur|Boron|Cobalt|Copper|Iron|Manganese|Molybdenum|Nickel|Sodium|Zinc|Chlorine|Silicon)\s*$/i;

const tidy = (s: string) =>
  s
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;:])/g, "$1")
    // a grade broken across lines: "15-0- 0-6"
    .replace(/(\d-)\s+(?=\d)/g, "$1")
    .trim();
/** dot leaders and rule underscores between a name and its value */
const unlead = (s: string) => s.replace(/(?:\s*[._…]){3,}\s*/g, "\t");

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

/** a GA line → [name, percent] or [percent, form]; null when it carries no value */
function gaLine(text: string): { first: boolean; pct: number; name: string } | null {
  const t = unlead(text).replace(/\t+/g, "\t").trim();
  const lead = t.match(/^(\d+(?:\.\d+)?)\s*%?\s*\t?\s*(.+)$/);
  if (lead && /[a-z]/i.test(lead[2] ?? "") && !/^\d/.test(lead[2] ?? ""))
    return { first: true, pct: Number(lead[1]), name: tidy((lead[2] ?? "").replace(/\t/g, " ")) };
  const tail =
    t.match(/^(.+?)\s*\t?\s*(\d+(?:\.\d+)?)\s*%$/) ?? t.match(/^(.+?)\t\s*(\d+(?:\.\d+)?)$/);
  if (tail)
    return { first: false, pct: Number(tail[2]), name: tidy((tail[1] ?? "").replace(/\t/g, " ")) };
  return null;
}

/** forms printed under a nutrient ("Chelated Zinc (Zn)", "Water Soluble Calcium (Ca)") */
const FORM =
  /^(chelated|water soluble|water insoluble|ammoniacal|nitrate|urea|slowly available|other water soluble|free|combined|complexed|coated slow)/i;

/** The precautionary text's parts, in the order they may appear. */
const KEYS: { key: string; re: RegExp; keepLabel?: boolean }[] = [
  { key: "nothaz", re: /Product is not classified as hazardous/i, keepLabel: true },
  { key: "signal", re: /\b(DANGER|WARNING|CAUTION)\b\s*:?/ },
  { key: "prev", re: /\b(?:Prevention|PRECAUTIONS?)\s*:/i },
  { key: "resp", re: /\bResponse\s*:/i },
  { key: "eyes", re: /\bIf in eyes\s*:/i },
  { key: "swallow", re: /\bIf swallowed\s*:/i },
  { key: "skin", re: /\bIf on skin(?:\s*\(or hair\))?\s*:/i },
  { key: "inhale", re: /\bIf inhaled\s*:/i },
  { key: "stor", re: /\bStorage\s*:/i },
  { key: "disp", re: /\b(?:Container\s+)?Disposal\s*:/i },
  { key: "keep", re: /\bKeep (?:away from|out of (?:the )?reach of) children/i, keepLabel: true },
];

const H = {
  info: /^PRODUCT INFORMATION\s*:?$/i,
  rates:
    /^(APPLICATION RATES?|CROP RECOMMENDATIONS?|RECOMMENDED RATES|RATES OF APPLICATION|USE RATES)\s*:?$/i,
  // a heading, not "directions, or improper application practices" mid-paragraph
  dir: /^(?:DIRECTIONS(?: FOR USE)?|Directions(?: [Ff]or [Uu]se)?)(?![,\w])\s*:?\s*(.*)$/,
  ga: /^GUARANTEED ANALYSIS\b/i,
  cos: /^CONDITIONS OF SALE\b/i,
  mfg: /^(MANUFACTURED|DISTRIBUTED|GUARANTEED) BY\b/i,
  prec: /^(PRECAUTIONARY STATEMENTS|FIRST AID|HAZARDS?)\s*:?$/i,
};
const SKIP =
  /^(Net (Weight|Contents)|Lot (#|Number)|rev\.?\s*\d|Chemical Dynamics|4206 Business|813-752|Our Business Is|Specimen\b)/i;
const PREC_START =
  /^(Prevention|PRECAUTIONS?|Response|If (in eyes|swallowed|on skin|inhaled)|Storage|(Container\s+)?Disposal|First Aid)\b[^:]{0,20}:|^Keep (away from|out of (the )?reach of) children|^Product is not classified as hazardous/i;
const SIGNAL_LINE = /^(DANGER|WARNING|CAUTION)\b/;

type Mode =
  "head" | "info" | "rates" | "dir" | "ga" | "derived" | "npf" | "npfDerived" | "prec" | "skip";

export function parseLabel(input: TagLine[], big: string[] = []): TagData {
  const ls = input
    .map((l) => ({
      ...l,
      text: l.text
        .replace(/[–—]/g, "-")
        .replace(/\bContinued\.{0,3}$/i, "")
        .trim(),
    }))
    .filter((l) => l.text);
  const sizes = ls.map((l) => l.size).sort((a, b) => a - b);
  const median = sizes[Math.floor(sizes.length / 2)] ?? 8;

  const all = ls.map((l) => l.text).join("\n");
  const code =
    all.match(/Guaranteed by:?\s*\t?\s*([A-Z]?\d{2,}[A-Z0-9-]*)/i)?.[1] ??
    all
      .match(/\|\s*(F\d{3,})\b|•\s*(F\d{3,})\b/)
      ?.slice(1)
      .find(Boolean) ??
    null;
  const lbs =
    all.match(/Lbs\.?\s*\/\s*Gal\.?\s*:?\s*\t?\s*(\d+(?:\.\d+)?)/i)?.[1] ??
    all.match(/Weight per gallon:?\s*(\d+(?:\.\d+)?)/i)?.[1];

  const title: string[] = [];
  const info: string[] = [];
  const rates: string[] = [];
  const dir: string[] = [];
  const derived: string[] = [];
  const npfDerived: string[] = [];
  const prec: string[] = [];
  const footnotes: string[] = [];
  const rows: GaRow[] = [];
  const nonPlantFood: GaRow[] = [];
  let grade: string | null = null;
  let parent: GaRow | null = null;
  let mode: Mode = "head";

  const onGa = (text: string) => {
    const g = gaLine(text);
    if (!g) {
      // a name with its value left blank (a tag's template rows): not guaranteed
      parent = null;
      return;
    }
    const { first, pct, name } = g;
    if (!pct) {
      if (!first) parent = null;
      return;
    }
    const n = nutrientOf(name);
    // "Soluble Potassium (K2O) Iron" + "(Fe)": a word that slipped onto the line above
    const prev = rows[rows.length - 1];
    if (!first && !n.nutrient && n.symbol && prev) {
      const slip = prev.nutrient.match(NUTRIENT_WORD);
      if (slip) {
        prev.nutrient = tidy(prev.nutrient.slice(0, slip.index));
        const p = nutrientOf(prev.nutrient);
        prev.nutrient = p.nutrient;
        if (p.symbol) prev.symbol = p.symbol;
        n.nutrient = slip[1] ?? "";
      }
    }
    const isForm =
      FORM.test(name) &&
      parent &&
      (!n.symbol || n.symbol === parent.symbol || /nitrogen/i.test(name));
    if (first || isForm) {
      if (!parent) return;
      const form =
        /^chelated$/i.test(name) && parent.nutrient
          ? `Chelated ${parent.nutrient}${parent.symbol ? ` (${parent.symbol})` : ""}`
          : name;
      (parent.children ??= []).push({ form, percent: pct });
      return;
    }
    const row: GaRow = {
      nutrient: n.nutrient,
      ...(n.symbol ? { symbol: n.symbol } : {}),
      percent: pct,
      ...(n.notMore ? { not_more_than: true } : {}),
    };
    rows.push(row);
    parent = row;
    return;
  };

  let lastCol = ls[0]?.col;
  for (const l of ls) {
    const text = l.text;
    const newCol = l.col !== lastCol;
    lastCol = l.col;
    const flat = text.replace(/\t/g, " ");
    // headings
    if (H.info.test(flat)) {
      mode = "info";
      continue;
    }
    if (H.rates.test(flat)) {
      mode = "rates";
      continue;
    }
    if (H.ga.test(flat)) {
      mode = "ga";
      parent = null;
      grade ??= flat.match(/(\d+(?:\.\d+)?-\d+(?:\.\d+)?-\d+(?:\.\d+)?)/)?.[1] ?? null;
      continue;
    }
    if (H.cos.test(flat) || /^Seller warrants/i.test(flat)) {
      mode = "skip";
      continue;
    }
    if (H.mfg.test(flat) && !/Guaranteed by:?\s*\t/i.test(text)) {
      mode = "skip";
      continue;
    }
    if (H.prec.test(flat)) {
      mode = "prec";
      continue;
    }
    const d = flat.match(H.dir);
    if (d && (d[1] === "" || mode !== "prec")) {
      mode = "dir";
      if (d[1]) dir.push(d[1]);
      continue;
    }
    if (
      SKIP.test(flat) ||
      /^Guaranteed by\b/i.test(flat) ||
      /Weight per gallon|Lbs\.?\s*\/\s*Gal/i.test(flat)
    )
      continue;
    // a tag's title: the big lines at the very top
    if (mode === "head" && l.size >= median * 1.5) {
      title.push(flat);
      continue;
    }
    // content that starts a part wherever it appears
    if (/^Derived from\s*:/i.test(flat) && mode !== "npf") {
      mode = "derived";
      derived.push(flat.replace(/^Derived from\s*:\s*/i, ""));
      continue;
    }
    if (/^(Also contains|Contains non[- ]plant)/i.test(flat)) {
      mode = "npf";
      continue;
    }
    if (
      /^Non[- ]plant food.*derived from\s*:/i.test(flat) ||
      (mode === "npf" && /^Derived from\s*:/i.test(flat))
    ) {
      mode = "npfDerived";
      npfDerived.push(flat.replace(/^.*?derived from\s*:\s*/i, ""));
      continue;
    }
    if (SIGNAL_LINE.test(flat) || PREC_START.test(flat)) mode = "prec";
    // an analysis with no heading: a column that opens on a nutrient and its percent
    if (newCol && mode !== "ga" && mode !== "npf") {
      const g = gaLine(text);
      if (g?.pct && !g.first && nutrientOf(g.name).nutrient) {
        mode = "ga";
        parent = null;
      }
    }
    if (/^\*/.test(flat) && (mode === "ga" || mode === "derived" || mode === "npf")) {
      footnotes.push(tidy(flat));
      continue;
    }

    switch (mode) {
      case "head":
      case "info":
        if (
          mode === "info" &&
          info.length &&
          ((l.gap && /:\s*\S|\bapply\b/i.test(flat)) ||
            /^[A-Z][^:.]{1,60}:\s+(Apply|Use)\b/.test(flat))
        ) {
          mode = "rates";
          rates.push(text);
        } else {
          mode = "info";
          info.push(flat);
        }
        break;
      case "rates":
        rates.push(text);
        break;
      case "dir":
        dir.push(flat);
        break;
      case "derived":
        // a paragraph after the sources: directions, or more about the product
        if (l.gap && !gaLine(text)) {
          if (/^(Use|Apply|Mix|Shake|Do not|For best)\b/i.test(flat)) {
            mode = "dir";
            dir.push(flat);
          } else {
            mode = "info";
            info.push(flat);
          }
          break;
        }
        // a GA line after Derived From (a value): back to the analysis
        if (gaLine(text)) {
          mode = "ga";
          onGa(text);
        } else derived.push(flat);
        break;
      case "ga":
        onGa(text);
        break;
      case "npf": {
        const g = gaLine(text);
        if (g && !g.first && g.pct)
          nonPlantFood.push({ nutrient: g.name.replace(/:$/, ""), percent: g.pct });
        break;
      }
      case "npfDerived":
        npfDerived.push(flat);
        break;
      case "prec":
        prec.push(flat);
        break;
      case "skip":
        break;
    }
  }

  // ---- precautionary text: split at its keywords ----
  const ptext = prec.join("\n");
  const hits: { key: string; at: number; end: number; keepLabel: boolean }[] = [];
  for (const k of KEYS) {
    const re = new RegExp(k.re.source, k.re.flags.includes("g") ? k.re.flags : `${k.re.flags}g`);
    for (const m of ptext.matchAll(re)) {
      if (k.key === "signal" && hits.some((h) => h.key === "signal")) continue;
      // "PRECAUTIONS:" inside a sentence isn't a part of its own
      if (k.key === "prev" && m.index && !/[\n.:]\s*$/.test(ptext.slice(0, m.index))) continue;
      hits.push({
        key: k.key,
        at: m.index ?? 0,
        end: (m.index ?? 0) + m[0].length,
        keepLabel: !!k.keepLabel,
      });
    }
  }
  hits.sort((a, b) => a.at - b.at);
  const sec: Record<string, string> = {};
  let statementsRaw = "";
  hits.forEach((h, n) => {
    const stop = hits[n + 1]?.at ?? ptext.length;
    const body = ptext.slice(h.keepLabel ? h.at : h.end, stop);
    if (h.key === "signal") statementsRaw = body;
    const t = tidy(body);
    if (t) sec[h.key] = sec[h.key] ? `${sec[h.key]} ${t}` : t;
  });
  const signalHit = hits.find((h) => h.key === "signal");
  const signalWord = signalHit
    ? ptext.slice(signalHit.at, signalHit.end).replace(/[\s:]/g, "").toUpperCase()
    : null;
  const notHazardous = !!sec["nothaz"] && !signalWord;
  // statements: one per sentence, semicolon or line; a line that starts lower-case continues
  const hazardStatements: string[] = [];
  for (const raw of statementsRaw.split(/\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const last = hazardStatements.length - 1;
    if (/^[a-z(]/.test(line) && last >= 0)
      hazardStatements[last] = `${hazardStatements[last]} ${line}`;
    else hazardStatements.push(line);
  }
  const statements = hazardStatements
    .flatMap((s) => s.split(/(?<=[.;])\s+(?=[A-Z])/))
    .map((s) => tidy(s.replace(/;$/, "")))
    .filter(Boolean)
    .map((s) => (/[.!]$/.test(s) ? s : `${s}.`));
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

  // ---- application rates: one entry per "Crop: Apply ..." ----
  const ratesList: { heading: string; body: string }[] = [];
  {
    const entries: string[] = [];
    let cur = "";
    rates.forEach((raw, k) => {
      const line = raw.replace(/\t/g, " ").trim();
      const ahead = `${line} ${rates[k + 1] ?? ""}`;
      const starts =
        !cur ||
        (/[.:]$/.test(cur.trim()) && /^[A-Z0-9]/.test(line) && /^[^:]{2,140}:\s/.test(ahead));
      if (starts && cur) entries.push(cur);
      cur = starts ? line : `${cur} ${line}`;
    });
    if (cur) entries.push(cur);
    for (const e of entries.map(tidy)) {
      const m = e.match(/^(.{2,140}?):\s+(?=\S)(.*)$/);
      if (m && !/\b(apply|use)\b/i.test(m[1] ?? ""))
        ratesList.push({ heading: m[1] ?? "", body: m[2] ?? "" });
      else if (ratesList.length) {
        const last = ratesList[ratesList.length - 1] as { heading: string; body: string };
        last.body = `${last.body} ${e}`;
      } else ratesList.push({ heading: "", body: e });
    }
  }

  const description = info.length ? tidy(info.join(" ")) : null;
  const subject =
    description?.match(/^(.{3,60}?)\s+(?:is|are|contains|provides|was)\b/)?.[1] ?? null;
  const tagTitle = tidy(title.join(" "));
  const display = big.map(tidy).filter(Boolean);
  const gradeLike = /^\d+(?:\.\d+)?-\d+(?:\.\d+)?-\d+/;
  const subtitle =
    display.filter((b) => !gradeLike.test(b) && !display.indexOf(b)).length && display.length > 1
      ? display
          .slice(1)
          .filter((b) => !gradeLike.test(b))
          .join(" ") || null
      : null;
  grade ??=
    display
      .map((b) => b.match(/^(\d+(?:\.\d+)?-\d+(?:\.\d+)?-\d+(?:\.\d+)?)/)?.[1])
      .find(Boolean) ?? null;
  const nameHints = [tagTitle, subject, display.join(" "), display[0]].filter(
    (s): s is string => !!s && s.length > 1,
  );

  return {
    title: tagTitle || subject || display.join(" "),
    nameHints,
    subtitle,
    display,
    grade,
    code,
    lbsPerGal: lbs ? Number(lbs) : null,
    rows,
    footnote: footnotes.length ? footnotes.join(" ") : null,
    derivedFrom: derived.length ? tidy(derived.join(" ")) : null,
    nonPlantFood,
    nonPlantFoodDerivedFrom: npfDerived.length ? tidy(npfDerived.join(" ")) : null,
    description,
    ratesList,
    directions: dir.length ? tidy(dir.join(" ")) : null,
    notHazardous,
    signalWord,
    hazardStatements: statements,
    precautionary,
  };
}

/** a specimen tag's lines (one column, title first) */
export const parseTag = (lines: TagLine[]): TagData => parseLabel(lines);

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
      /cancer|genetic defects|fertility|unborn child|damage to organs|damage to (?:the )?[\w ]{0,30}?(?:system|organs)|allergy or asthma|enters airways|breast-fed/i,
    )
  )
    out.add("GHS08");
  const irritation = /skin irritation|eye irritation|allergic skin reaction/i;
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
    src: "uploaded label",
  }) as Product;

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** "Dyna-Flo 8-24-8 121126.pdf" → "Dyna-Flo 8-24-8" (dates, "label", "editable" dropped) */
export function fileStem(file: string): string {
  return tidy(
    file
      .replace(/^.*[\\/]/, "")
      .replace(/\.[a-z0-9]+$/i, "")
      .replace(/[_]+/g, " ")
      .replace(/\b(labels?|editable|specimen|tag|final|print|proof|copy|v\d+)\b/gi, " ")
      .replace(/\b\d{5,8}\b/g, " ")
      .replace(/\b\d{1,2}[-.]\d{1,2}[-.]\d{2,4}\b(?!-)/g, " "),
  );
}

/** catalog product for a name: exact or a unique start, then brand + name inside it */
export function matchTagProduct(title: string): Product | null {
  if (!title.trim()) return null;
  const direct = findProduct(title).product;
  if (direct) return direct;
  const t = squash(title);
  if (t.length < 4) return null;
  // the longest brand + name the text starts with, then name alone after the brand
  const hits = PRODUCTS.filter((p) => {
    const full = squash(`${p.brand}${p.name}`);
    return (
      t === full ||
      t.startsWith(full) ||
      (t.startsWith(squash(p.brand)) && t.includes(squash(p.name)) && squash(p.name).length >= 3)
    );
  });
  if (hits.length === 1) return hits[0] as Product;
  if (hits.length > 1) {
    // most specific: the longest name that fits
    const best = [...hits].sort((a, b) => squash(b.name).length - squash(a.name).length);
    if (squash((best[0] as Product).name).length > squash((best[1] as Product).name).length)
      return best[0] as Product;
  }
  return null;
}

const BRANDS = [...new Set(PRODUCTS.map((p) => p.brand as string))].sort(
  (a, b) => b.length - a.length,
);
const ELEMENTS: [string, string][] = [
  ["iron", "fe"],
  ["zinc", "zn"],
  ["manganese", "mn"],
  ["magnesium", "mg"],
  ["calcium", "ca"],
  ["copper", "cu"],
  ["boron", "b"],
  ["sulfur", "s"],
  ["silicon", "si"],
  ["molybdenum", "mo"],
];
const brandIn = (text: string) => BRANDS.find((b) => squash(text).startsWith(squash(b))) ?? null;
const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/(\d)-(?=\d)/g, "$1~")
    .split(/[^a-z0-9~]+/)
    .filter((w) => w.length >= 2 || /\d/.test(w));

/**
 * The catalog product a label or tag is for. Its brand (from the file name, the text
 * or the title) limits the choice; then an exact name, or the best score on grade and
 * name words, wins, and only when it clearly beats the next one.
 */
function matchSource(tag: TagData, stem: string, hints: string[]): Product | null {
  const brand = [stem, ...hints].map(brandIn).find(Boolean) ?? null;
  const pool = brand ? PRODUCTS.filter((p) => p.brand === brand) : PRODUCTS;
  for (const h of hints) {
    const p = matchTagProduct(h);
    if (p && (!brand || p.brand === brand)) return p;
  }
  let text = ` ${words([stem, ...hints, tag.description?.slice(0, 80) ?? ""].join(" ")).join(" ")} `;
  // names use symbols where labels spell the element out ("15-0-0-6 Fe" / "Iron")
  for (const [el, sym] of ELEMENTS) if (text.includes(` ${el} `)) text += `${sym} `;
  const grade = tag.grade?.replace(/-/g, "~");
  const scored = pool
    .map((p) => {
      const nameWords = words(p.name).filter((w) => !/^(dyna|flo|gold|green|gro)$/.test(w));
      let score = 0;
      for (const w of nameWords) score += text.includes(` ${w} `) ? (/\d/.test(w) ? 3 : 2) : -1;
      const pg = words(p.grade)[0] ?? "";
      if (grade && (pg === grade || nameWords.includes(grade))) score += 4;
      return { p, score };
    })
    .sort((a, b) => b.score - a.score);
  const [first, second] = scored;
  if (first && first.score >= 4 && (!second || first.score - second.score >= 2)) return first.p;
  return null;
}

export interface TagLabel {
  product: Product;
  /** the catalog product it matched, if any */
  matched: boolean;
  content: LabelContent;
  tag: TagData;
  /** "Dyna-Flo 8-24-8 121126.pdf, page 2" */
  source: string;
  /** claims for the line under the name, from the source's display type */
  claims: string[];
  /** what was read, for the builder's status line */
  summary: string;
  notes: string[];
}

export function labelFromTag(
  tag: TagData,
  fileName: string,
  page?: { n: number; of: number },
): TagLabel {
  const notes: string[] = [];
  const stem = fileStem(fileName);
  const hints = [...tag.nameHints, stem, stem && tag.grade ? `${stem} ${tag.grade}` : ""].filter(
    Boolean,
  );
  const found = matchSource(tag, stem, hints);
  const name = tag.title || stem || "Product";
  const brandGuess =
    [...new Set(PRODUCTS.map((p) => p.brand as string))]
      .sort((a, b) => b.length - a.length)
      .find((b) => squash(name).startsWith(squash(b)) || squash(stem).startsWith(squash(b))) ?? "";
  const product =
    found ??
    blankProduct(
      `tag-${squash(name) || "product"}`,
      brandGuess || "Miscellaneous",
      squash(name).startsWith(squash(brandGuess)) && brandGuess
        ? tidy(name.slice(brandGuess.length).replace(/^[\s-]+/, "")) || name
        : name,
      tag.grade ?? "",
    );
  if (!found) notes.push(`"${name}" isn't in the catalog: the label is made from this file alone.`);
  const base = contentForProduct(product);
  const ghs = pictogramsFor(tag.hazardStatements);
  if (tag.signalWord && !ghs.length)
    notes.push(
      tag.hazardStatements.length
        ? "There's a signal word but no hazard statement that names a pictogram: check the SDS."
        : `The label says ${tag.signalWord} with no hazard statements, so no pictogram is drawn: check the SDS.`,
    );
  if (ghs.length)
    notes.push(
      `Pictograms chosen from the hazard statements (${ghs.join(", ")}): confirm against the SDS.`,
    );
  if (!tag.rows.length) notes.push("No guaranteed analysis rows with values were found.");
  if (!tag.signalWord && !tag.notHazardous)
    notes.push("No signal word or hazard line was found: check the hazard section.");
  const rates = tag.ratesList.map((r) => ({
    heading: r.heading || "Application rates",
    body: r.body,
  }));
  const borrowed: string[] = [];
  if (found && !tag.directions && base.directions) borrowed.push("directions");
  if (found && !rates.length && base.application_rates.length) borrowed.push("application rates");
  if (found && !tag.description && base.description) borrowed.push("product information");
  if (borrowed.length)
    notes.push(
      `From the catalog's copy of the label (this file has none): ${borrowed.join(", ")}.`,
    );
  const content: LabelContent = {
    ...base,
    guaranteed_analysis: { rows: tag.rows, footnote: tag.footnote },
    derived_from: tag.derivedFrom ?? base.derived_from,
    non_plant_food: tag.nonPlantFood.length ? tag.nonPlantFood : base.non_plant_food,
    non_plant_food_derived_from: tag.nonPlantFoodDerivedFrom ?? base.non_plant_food_derived_from,
    weight_per_gallon_lbs: tag.lbsPerGal ?? base.weight_per_gallon_lbs,
    description: tag.description ?? (found ? base.description : null),
    directions: tag.directions ?? (found ? base.directions : null),
    use_notes: tag.directions ? null : found ? base.use_notes : null,
    application_rates: rates.length ? rates : found ? base.application_rates : [],
    signal_word: tag.signalWord,
    not_hazardous: tag.notHazardous,
    hazard_statements: tag.hazardStatements,
    ghs_pictograms: ghs,
    precautionary: tag.precautionary,
    version: "draft",
    status: "draft",
    seeded_from: `${fileName}${page && page.of > 1 ? ` p${page.n}` : ""}`,
    review_notes: [
      base.review_notes,
      `Built from ${fileName}${page && page.of > 1 ? `, page ${page.n}` : ""}${tag.code ? ` (${tag.code})` : ""}.`,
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
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const summary = [
    found ? `Matched ${product.brand} ${product.name}` : `Read "${name}"`,
    tag.grade ? `grade ${tag.grade}` : null,
    plural(gaCount, "analysis line"),
    tag.lbsPerGal ? `${tag.lbsPerGal} lb/gal` : null,
    rates.length ? plural(rates.length, "rate") : null,
    tag.directions ? "directions" : null,
    tag.notHazardous
      ? "not hazardous"
      : tag.signalWord
        ? `${tag.signalWord}, ${plural(tag.hazardStatements.length, "hazard statement")}`
        : null,
    plural(precCount, "precaution"),
  ]
    .filter(Boolean)
    .join(" · ");
  const nameKey = squash(`${product.brand} ${product.name} ${name}`);
  const sub = tag.display
    .filter(
      (d) => !/^\d+(?:\.\d+)?-\d+/.test(d) && !nameKey.includes(squash(d)) && !BRANDS.includes(d),
    )
    .join(" ");
  const claims = sub ? [tidy(sub)] : [];
  return {
    product,
    matched: !!found,
    content,
    tag,
    source: `${fileName}${page && page.of > 1 ? `, page ${page.n}` : ""}`,
    claims,
    summary,
    notes,
  };
}
