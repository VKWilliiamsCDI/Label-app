import type { Product } from "@/data/products";
import type { FrontCopy } from "./engine";
import { draftFromProduct } from "./seed";
import type { LabelContent, Partner } from "./types";

/**
 * Builder defaults for any catalog product.
 *
 * Numbers (GA, derived from, weight per gallon, rates, description) come from the
 * catalog via draftFromProduct. Compliance text the catalog doesn't have —
 * directions, hazards, precautions, warranty — is filled with BRACKETED stand-ins
 * so a proof can be laid out without anyone mistaking it for approved copy.
 * Once label_content rows are approved, they replace all of this.
 */
const SI = (what: string) => `[${what}: approved copy from compliance]`;

/** CDI's standard Conditions of Sale (from the Super K label, rev 10 26 26). */
export const CDI_CONDITIONS_OF_SALE =
  "Seller warrants that products will be labeled as required under state and federal law and that they conform to the label description. Any non-conformance must be reported in writing to Seller within thirty (30) days after purchase as a prerequisite to maintaining any claim against Seller. Buyer agrees to inspect all products purchased immediately upon delivery. THE SELLER'S LIABILITY ON THIS WARRANTY IS LIMITED IN AMOUNT TO THE PURCHASE PRICE OF THE PRODUCT. THIS WARRANTY IS IN LIEU OF ALL OTHER WARRANTIES, EXPRESSED OR IMPLIED, INCLUDING WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE. THERE ARE NO WARRANTIES WHICH EXTEND BEYOND THIS STATEMENT.";

export function contentForProduct(p: Product): LabelContent {
  const c = draftFromProduct(p);
  return {
    ...c,
    directions: c.directions ?? `{product_name}: ${SI("Directions for use")}`,
    small_plot_rate: c.small_plot_rate ?? SI("Small-plot rate"),
    coverage_per_unit: c.coverage_per_unit ?? SI("Coverage per jug"),
    warranty_text: c.warranty_text ?? CDI_CONDITIONS_OF_SALE,
    precautionary: {
      prevention: SI("Prevention statements"),
      response: { general: SI("Response statements") },
      storage: SI("Storage"),
      disposal: SI("Disposal"),
      other: "KEEP OUT OF REACH OF CHILDREN.",
      ...c.precautionary,
    },
    signal_word: c.signal_word ?? "[SIGNAL WORD]",
    hazard_statements: c.hazard_statements.length ? c.hazard_statements : [SI("Hazard statement")],
    storage_temp: c.storage_temp,
    version: "draft",
  };
}

const TYPE_WORDS: Record<string, string> = {
  humic: "Humic Acid Soil Amendment",
  "carbon-biostim": "Carbon-Based Biostimulant",
  biostim: "Biostimulant",
  "wetting-agent": "Wetting Agent",
  adjuvant: "Spray Adjuvant",
};

export function defaultFront(p: Product, content: LabelContent): FrontCopy {
  const liquid = (p.form ?? "liquid") === "liquid";
  const nForms = content.guaranteed_analysis.rows.find((r) => r.symbol === "N")?.children ?? [];
  const slow = nForms.some((c) => c.form.startsWith("Other Water Soluble"));
  return {
    tagline: "More nutrition. Bigger results.",
    productType: TYPE_WORDS[p.type] ?? (liquid ? "Liquid Fertilizer" : "Fertilizer"),
    secondaryClaim: slow ? "Controlled-release nitrogen" : "",
    benefits: [
      { icon: "sprout", line1: "Faster", line2: "green-up" },
      { icon: "droplets", line1: "Easy to apply", line2: "through any sprayer" },
      { icon: "leaf", line1: "Healthier", line2: "plants" },
      { icon: "trending-up", line1: "Bigger", line2: "results" },
    ],
    headline: "Feed the plot. Grow the results.",
    madeInUsa: true,
    claims: [
      TYPE_WORDS[p.type] ?? (liquid ? "Liquid fertilizer" : "Fertilizer"),
      ...(slow ? ["Slow-release nitrogen"] : []),
    ],
  };
}

/** A partner built from what the builder form collects. */
export function partnerFromForm(f: {
  name: string;
  primary: string;
  accent: string;
  logoIsLight: boolean;
  street?: string;
  cityLine?: string;
  phone?: string;
  website?: string;
}): Partner {
  return {
    id: "builder",
    account_no: null,
    name: f.name || "Partner",
    legal_name: f.name || null,
    logo_path: null,
    logo_alt_path: null,
    primary_hex: f.primary,
    secondary_hex: null,
    accent_hex: f.accent,
    site_colors: [],
    logo_is_light: f.logoIsLight,
    street: f.street || null,
    city: f.cityLine || null,
    state: null,
    zip: null,
    phone: f.phone || null,
    website: f.website || null,
    notes: null,
  };
}
