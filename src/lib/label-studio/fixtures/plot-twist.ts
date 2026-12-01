import type { LabelInput } from "../engine";
import type { LabelContent, Partner } from "../types";

/**
 * Layout fixture for the tall back (PN 105785, Plot Twist Plant Juice).
 *
 * NOT COMPLIANCE TEXT. The proof PDF isn't in the repo yet, so:
 *  - the guaranteed analysis numbers come from the spec (section 4);
 *  - derived-from comes from the catalog's dz-18-3-6, whose N split does NOT
 *    match the proof (9.7/0.9/0.9/6.5 vs 9.30/1.30/0.90/6.50) — open item for Eric;
 *  - directions, hazards, precautions, warranty, address and colors are
 *    stand-in copy of about the right length, so the layout can be judged.
 * Replace every field from the proof when it lands in fixtures/.
 */

export const PLOT_TWIST_PARTNER: Partner = {
  id: "fixture-plot-twist",
  account_no: null,
  name: "Plot Twist",
  legal_name: "Plot Twist (legal name from proof)",
  logo_path: null,
  logo_alt_path: null,
  primary_hex: "#2E5E2B",
  secondary_hex: null,
  accent_hex: "#F2A900",
  site_colors: [],
  logo_is_light: false,
  street: "Street address from proof",
  city: "City",
  state: "ST",
  zip: "00000",
  phone: "000-000-0000",
  website: "plottwist.example",
  notes: "fixture",
};

export const PLANT_JUICE_CONTENT: LabelContent = {
  product_id: "dz-18-3-6",
  guaranteed_analysis: {
    rows: [
      {
        nutrient: "Total Nitrogen",
        symbol: "N",
        percent: 18,
        children: [
          { form: "Urea Nitrogen", percent: 9.3 },
          { form: "Nitrate Nitrogen", percent: 1.3 },
          { form: "Ammoniacal Nitrogen", percent: 0.9 },
          { form: "Other Water Soluble Nitrogen*", percent: 6.5 },
        ],
      },
      { nutrient: "Available Phosphate", symbol: "P2O5", percent: 3 },
      { nutrient: "Soluble Potash", symbol: "K2O", percent: 6 },
      { nutrient: "Chlorine", symbol: "Cl", percent: 1, not_more_than: true },
    ],
    footnote: "*6.50% slowly available nitrogen from urea-triazone.",
  },
  directions:
    "{product_name} may be applied undiluted or mixed with water through any standard sprayer. Apply to food plots, forage and wildlife plantings at planting and again every 4 to 6 weeks during active growth. Shake or agitate well before use. Do not apply to plants under drought or heat stress.",
  small_plot_rate: "Mix 4 oz per gallon of water and apply to 1,000 sq ft.",
  coverage_per_unit: "One 2.5-gallon jug treats up to 5 acres.",
  derived_from:
    "Urea-triazone, phosphoric acid, aqua ammonia, potassium nitrate, potassium thiosulfate.",
  non_plant_food: [],
  non_plant_food_derived_from: null,
  application_rates: [],
  use_notes: null,
  description: null,
  warranty_text:
    "Seller warrants that this product conforms to the chemical description on the label. To the extent consistent with applicable law, seller makes no other warranty, express or implied, and buyer assumes all risk of use or handling not in accordance with the directions.",
  precautionary: {
    prevention: "Wash hands thoroughly after handling. Wear protective gloves and eye protection.",
    response: {
      skin: "Wash with plenty of water. If irritation occurs, get medical advice.",
      eyes: "Rinse cautiously with water for several minutes. Remove contact lenses if present and easy to do. Continue rinsing. If eye irritation persists, get medical advice.",
      ingestion: "Rinse mouth. Call a poison center or doctor if you feel unwell.",
      inhalation: "Remove person to fresh air and keep comfortable for breathing.",
    },
    storage: "Store in original container in a cool, dry place. Keep from freezing.",
    disposal:
      "Dispose of contents and container in accordance with local, state and federal regulations.",
    other: "KEEP OUT OF REACH OF CHILDREN. Read the SDS before use.",
  },
  signal_word: "WARNING",
  hazard_statements: ["Causes serious eye irritation."],
  ghs_pictograms: ["GHS07"],
  weight_per_gallon_lbs: 10.4,
  storage_temp: "Store above 32°F.",
  state_reg_notes: null,
  version: "FIXTURE",
  status: "draft",
  approved_by: null,
  approved_at: null,
};

export const PLOT_TWIST_TALL_INPUT: LabelInput = {
  content: PLANT_JUICE_CONTENT,
  partner: PLOT_TWIST_PARTNER,
  productName: "Plant Juice",
  // placeholder UPC (valid check digit) until the partner SKU has a real one
  upc: "012345678905",
  jugSizeGal: 2.5,
  logo: null,
  mock: false,
};

/** Tall front (PN 105784): same partner and content, plus stand-in marketing copy. */
export const PLOT_TWIST_TALL_FRONT_INPUT: LabelInput = {
  ...PLOT_TWIST_TALL_INPUT,
  front: {
    tagline: "More nutrition. Bigger results.",
    productType: "Liquid Fertilizer",
    secondaryClaim: "Controlled-release nitrogen",
    benefits: [
      { icon: "sprout", line1: "Faster", line2: "green-up" },
      { icon: "droplets", line1: "Easy to apply", line2: "through any sprayer" },
      { icon: "timer", line1: "Feeds longer", line2: "with slow-release N" },
      { icon: "wheat", line1: "Bigger", line2: "forage yields" },
    ],
    headline: "Feed the plot. Grow the herd.",
    madeInUsa: true,
  },
};
