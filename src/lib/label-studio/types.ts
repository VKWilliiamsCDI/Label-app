/** Row shapes for the Label Studio tables (supabase/migrations/20261201000000_label_studio.sql). */

export interface GaChild {
  /** e.g. "Urea Nitrogen" */
  form: string;
  percent: number;
}

export interface GaRow {
  /** e.g. "Total Nitrogen" */
  nutrient: string;
  /** e.g. "N", "P2O5" — printed in parentheses after the nutrient */
  symbol?: string;
  percent: number;
  /** "Chlorine (Cl), not more than 1.00%" */
  not_more_than?: boolean;
  /** indented sub-rows, percent printed on the left */
  children?: GaChild[];
}

export interface GuaranteedAnalysis {
  rows: GaRow[];
  footnote: string | null;
}

export interface Precautionary {
  prevention?: string;
  response?: {
    general?: string;
    skin?: string;
    eyes?: string;
    ingestion?: string;
    inhalation?: string;
  };
  storage?: string;
  disposal?: string;
  /** keep-away / read-SDS line */
  other?: string;
}

export interface LabelContent {
  product_id: string;
  guaranteed_analysis: GuaranteedAnalysis;
  /** contains {product_name} where the partner's product name goes */
  directions: string | null;
  small_plot_rate: string | null;
  coverage_per_unit: string | null;
  derived_from: string | null;
  non_plant_food: GaRow[];
  non_plant_food_derived_from: string | null;
  application_rates: { heading: string; body: string }[];
  use_notes: string | null;
  description: string | null;
  warranty_text: string | null;
  precautionary: Precautionary;
  /** DANGER | WARNING | CAUTION; a bracketed stand-in in builder drafts */
  signal_word: string | null;
  /** the label states "not classified as hazardous under 29 CFR 1910.1200" */
  not_hazardous?: boolean;
  hazard_statements: string[];
  /** GHS codes, e.g. "GHS07" */
  ghs_pictograms: string[];
  weight_per_gallon_lbs: number | null;
  storage_temp: string | null;
  state_reg_notes: string | null;
  version: string;
  status: "draft" | "approved";
  approved_by: string | null;
  approved_at: string | null;
  seeded_from?: string | null;
  review_notes?: string | null;
}

export interface Partner {
  id: string;
  account_no: string | null;
  name: string;
  legal_name: string | null;
  logo_path: string | null;
  logo_alt_path: string | null;
  primary_hex: string | null;
  secondary_hex: string | null;
  accent_hex: string | null;
  site_colors: string[];
  logo_is_light: boolean;
  street: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  phone: string | null;
  website: string | null;
  notes: string | null;
}

export interface PartnerSku {
  id: string;
  partner_id: string;
  product_id: string;
  partner_product_name: string;
  upc: string | null;
  jug_size_gal: number | null;
}

export interface Benefit {
  icon: string;
  line1: string;
  line2?: string;
}

export interface LabelJob {
  id: string;
  partner_id: string;
  product_id: string;
  partner_sku_id: string | null;
  format: "tall" | "squat";
  partner_product_name: string;
  tagline: string | null;
  analysis_line: string | null;
  product_type: string | null;
  secondary_claim: string | null;
  headline: string | null;
  made_in_usa: boolean;
  benefits: Benefit[];
  net_contents: string | null;
  coverage_line: string | null;
  mock_mode: boolean;
  content_version: string | null;
  created_by: string | null;
  created_by_email: string | null;
  created_at: string;
  exported_pdf_path: string | null;
  exported_pptx_path: string | null;
}

/** UPC-A: 12 digits, last one a check digit. Mirrors public.upc_a_valid(). */
export function upcAValid(upc: string): boolean {
  if (!/^\d{12}$/.test(upc)) return false;
  const d = upc.split("").map(Number);
  let sum = 0;
  for (let i = 0; i < 11; i++) sum += (d[i] ?? 0) * (i % 2 === 0 ? 3 : 1);
  return (10 - (sum % 10)) % 10 === d[11];
}

/** Net weight on the back label: weight per gallon × jug size, shown read-only. */
export function netWeightLbs(weightPerGallon: number | null, jugGal: number | null): number | null {
  if (weightPerGallon == null || jugGal == null) return null;
  return Math.round(weightPerGallon * jugGal * 100) / 100;
}
