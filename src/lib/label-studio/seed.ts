import type { Product } from "@/data/products";
import type { GaRow, LabelContent } from "./types";

/**
 * Draft `label_content` rows built from the TypeScript catalog in src/data.
 * Everything here is a starting point for Eric: rows are always `draft`, and
 * whatever the catalog can't vouch for is listed in `review_notes`.
 * The safety text (signal word, hazards, precautions, directions, warranty)
 * isn't in the catalog at all and stays empty.
 */

/** AAPFCO order. Si last as a beneficial substance. */
const NUTRIENTS: [keyof Product, string, string][] = [
  ["P", "Available Phosphate", "P2O5"],
  ["K", "Soluble Potash", "K2O"],
  ["Ca", "Calcium", "Ca"],
  ["Mg", "Magnesium", "Mg"],
  ["S", "Sulfur", "S"],
  ["B", "Boron", "B"],
  ["Cu", "Copper", "Cu"],
  ["Fe", "Iron", "Fe"],
  ["Mn", "Manganese", "Mn"],
  ["Mo", "Molybdenum", "Mo"],
  ["Zn", "Zinc", "Zn"],
  ["Si", "Soluble Silicon", "Si"],
];

const NPF: [keyof Product, string][] = [
  ["humic", "Humic Acids"],
  ["fulvic", "Fulvic Acids"],
  ["molasses", "Molasses"],
  ["seaweed", "Seaweed Extract (Ascophyllum nodosum)"],
  ["amino", "Amino Acids"],
  ["polyol", "Polyols"],
  ["bacillus", "Bacillus spp."],
];

const round2 = (n: number) => Math.round(n * 100) / 100;

export function draftFromProduct(p: Product): LabelContent {
  const notes: string[] = [];
  const rows: GaRow[] = [];

  if (p.N > 0) {
    const forms: [number, string][] = [
      [p.n_amm, "Ammoniacal Nitrogen"],
      [p.n_nitrate, "Nitrate Nitrogen"],
      [p.n_urea, "Urea Nitrogen"],
      [p.n_srn, "Other Water Soluble Nitrogen*"],
    ];
    const sum = round2(forms.reduce((s, [v]) => s + v, 0));
    const row: GaRow = { nutrient: "Total Nitrogen", symbol: "N", percent: p.N };
    if (sum === 0)
      notes.push(`No nitrogen split in the catalog (N ${p.N}%). Enter the N forms from the label.`);
    else if (Math.abs(sum - p.N) > 0.05)
      notes.push(
        `N forms add up to ${sum}% but total N is ${p.N}%. Check the label; forms left out.`,
      );
    else row.children = forms.filter(([v]) => v > 0).map(([v, form]) => ({ form, percent: v }));
    if (p.n_srn > 0)
      notes.push("Slow-release N present: write the footnote (source of the slowly available N).");
    rows.push(row);
  }
  for (const [key, nutrient, symbol] of NUTRIENTS) {
    const v = p[key] as number;
    if (v > 0) rows.push({ nutrient, symbol, percent: v });
  }
  if (/\bCl\s*(≤|<=|not more than)/i.test(p.derived)) {
    const m = p.derived.match(/Cl\s*(?:≤|<=|not more than)\s*([\d.]+)\s*%/i);
    if (m)
      rows.push({ nutrient: "Chlorine", symbol: "Cl", percent: Number(m[1]), not_more_than: true });
  }
  if (p.chelate && p.chelate !== "none")
    notes.push(
      `Catalog says micros are chelated (${p.chelate}): add the chelated sub-rows from the label.`,
    );

  // "Derived from ... NPFI: ..." → split the non-plant-food part out
  const [derived, npfi] = p.derived.split(/\s*NPFI(?: from)?:?\s*/i);
  const non_plant_food = NPF.filter(([k]) => (p[k] as number) > 0).map(([k, nutrient]) => ({
    nutrient,
    percent: p[k] as number,
  }));

  if (p.wt == null) notes.push("Weight per gallon is missing in the catalog.");
  if (/verify|appears copied/i.test(p.derived))
    notes.push(`Catalog flags derived-from: "${p.derived}"`);
  if (!p.desc.trim()) notes.push("No description in the catalog.");

  return {
    product_id: p.id,
    guaranteed_analysis: { rows, footnote: null },
    directions: null,
    small_plot_rate: null,
    coverage_per_unit: null,
    derived_from: derived?.trim() || null,
    non_plant_food,
    non_plant_food_derived_from: npfi?.trim() || null,
    application_rates: /^per label\.?$/i.test(p.rates.trim())
      ? []
      : [{ heading: "Application rates", body: p.rates }],
    use_notes: null,
    description: p.desc.trim() || null,
    warranty_text: null,
    precautionary: {},
    signal_word: null,
    hazard_statements: [],
    ghs_pictograms: [],
    weight_per_gallon_lbs: p.wt,
    storage_temp: null,
    state_reg_notes: null,
    version: "draft",
    status: "draft",
    approved_by: null,
    approved_at: null,
    seeded_from: p.src,
    review_notes: notes.length ? notes.join("\n") : null,
  };
}
