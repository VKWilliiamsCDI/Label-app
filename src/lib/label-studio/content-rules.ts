import type { GaRow, LabelContent, Precautionary } from "./types";

/**
 * Shared by the compliance editor (browser) and the content server functions:
 * - cleanContent: turns whatever the editor sent into a well-formed label_content row
 * - approvalProblems: what still blocks approval (stand-ins, missing version, ...)
 * - suggestVersion: the next version name, e.g. "02 12.2026"
 */

/** Columns of label_content that the editor writes (everything but the approval fields). */
export const CONTENT_FIELDS = [
  "guaranteed_analysis",
  "directions",
  "small_plot_rate",
  "coverage_per_unit",
  "derived_from",
  "non_plant_food",
  "non_plant_food_derived_from",
  "application_rates",
  "use_notes",
  "description",
  "warranty_text",
  "precautionary",
  "signal_word",
  "not_hazardous",
  "hazard_statements",
  "ghs_pictograms",
  "weight_per_gallon_lbs",
  "storage_temp",
  "state_reg_notes",
  "review_notes",
] as const;

export const SIGNAL_WORDS = ["DANGER", "WARNING", "CAUTION"] as const;
const GHS_CODE = /^GHS0[1-9]$/;

const str = (v: unknown, max = 20_000): string | null => {
  if (typeof v !== "string") return null;
  const t = v.replace(/\r\n/g, "\n").trim();
  return t ? t.slice(0, max) : null;
};
const num = (v: unknown): number | null => {
  const n = typeof v === "string" ? Number(v.trim()) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

function gaRows(v: unknown): GaRow[] {
  return arr(v)
    .map((r) => {
      const o = obj(r);
      const nutrient = str(o["nutrient"], 200);
      const percent = num(o["percent"]);
      if (!nutrient || percent === null) return null;
      const row: GaRow = { nutrient, percent };
      const symbol = str(o["symbol"], 20);
      if (symbol) row.symbol = symbol;
      if (o["not_more_than"] === true) row.not_more_than = true;
      const children = arr(o["children"])
        .map((c) => {
          const co = obj(c);
          const form = str(co["form"], 200);
          const p = num(co["percent"]);
          return form && p !== null ? { form, percent: p } : null;
        })
        .filter((c): c is { form: string; percent: number } => c !== null);
      if (children.length) row.children = children;
      return row;
    })
    .filter((r): r is GaRow => r !== null);
}

function precautionary(v: unknown): Precautionary {
  const o = obj(v);
  const r = obj(o["response"]);
  const out: Precautionary = {};
  for (const k of ["prevention", "storage", "disposal", "other"] as const) {
    const s = str(o[k]);
    if (s) out[k] = s;
  }
  const response: NonNullable<Precautionary["response"]> = {};
  for (const k of ["general", "skin", "eyes", "ingestion", "inhalation"] as const) {
    const s = str(r[k]);
    if (s) response[k] = s;
  }
  if (Object.keys(response).length) out.response = response;
  return out;
}

/** The editable part of a label_content row, normalized. Approval fields are left to the caller. */
export function cleanContent(
  raw: unknown,
): Omit<LabelContent, "product_id" | "version" | "status" | "approved_by" | "approved_at"> {
  const o = obj(raw);
  const ga = obj(o["guaranteed_analysis"]);
  const signal = str(o["signal_word"], 20)?.toUpperCase() ?? null;
  return {
    guaranteed_analysis: { rows: gaRows(ga["rows"]), footnote: str(ga["footnote"]) },
    directions: str(o["directions"]),
    small_plot_rate: str(o["small_plot_rate"]),
    coverage_per_unit: str(o["coverage_per_unit"]),
    derived_from: str(o["derived_from"]),
    non_plant_food: gaRows(o["non_plant_food"]),
    non_plant_food_derived_from: str(o["non_plant_food_derived_from"]),
    application_rates: arr(o["application_rates"])
      .map((r) => {
        const ro = obj(r);
        const heading = str(ro["heading"], 500) ?? "";
        const body = str(ro["body"]) ?? "";
        return heading || body ? { heading, body } : null;
      })
      .filter((r): r is { heading: string; body: string } => r !== null),
    use_notes: str(o["use_notes"]),
    description: str(o["description"]),
    warranty_text: str(o["warranty_text"]),
    precautionary: precautionary(o["precautionary"]),
    signal_word: signal && (SIGNAL_WORDS as readonly string[]).includes(signal) ? signal : null,
    not_hazardous: o["not_hazardous"] === true,
    hazard_statements: arr(o["hazard_statements"])
      .map((s) => str(s, 2000))
      .filter((s): s is string => !!s),
    ghs_pictograms: [
      ...new Set(
        arr(o["ghs_pictograms"])
          .map((s) => str(s, 10)?.toUpperCase())
          .filter((s): s is string => !!s && GHS_CODE.test(s)),
      ),
    ].sort(),
    weight_per_gallon_lbs: num(o["weight_per_gallon_lbs"]),
    storage_temp: str(o["storage_temp"]),
    state_reg_notes: str(o["state_reg_notes"]),
    review_notes: str(o["review_notes"]),
  };
}

/** Stand-in text the builder fills in (stand-in.ts, designs.ts): never approvable. */
const STAND_IN = /\[[^\]]*(approved copy from compliance|SIGNAL WORD)[^\]]*\]/i;

/** Reasons the content can't be approved yet; empty when it can. */
export function approvalProblems(c: ReturnType<typeof cleanContent>, version: string): string[] {
  const out: string[] = [];
  const v = version.trim();
  if (!v) out.push("Give the version a name, e.g. 01 12.2026.");
  else if (v.toLowerCase() === "draft") out.push('The version can\'t be called "draft".');
  if (!c.guaranteed_analysis.rows.length) out.push("The guaranteed analysis has no rows.");
  if (!c.signal_word && !c.not_hazardous && (c.hazard_statements.length || c.ghs_pictograms.length))
    out.push("Hazard statements or pictograms are set but there's no signal word.");
  const text = JSON.stringify(c);
  if (STAND_IN.test(text))
    out.push("Some text is still a [bracketed] stand-in. Replace it with the approved wording.");
  return out;
}

/** "03 12.2026": one more than the highest number used so far, then month.year. */
export function suggestVersion(used: string[], now = new Date()): string {
  const top = Math.max(0, ...used.map((v) => Number(/^\s*(\d+)/.exec(v)?.[1] ?? 0)));
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  return `${String(top + 1).padStart(2, "0")} ${mm}.${now.getFullYear()}`;
}
