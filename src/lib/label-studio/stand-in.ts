import type { Product } from "@/data/products";
import type { LabelCopy } from "./engine";
import labelCopy from "./label-copy.json";
import { draftFromProduct } from "./seed";
import type { LabelContent, Partner } from "./types";

/**
 * Builder defaults for any catalog product.
 *
 * Numbers (GA, derived from, weight per gallon, description) come from the catalog via
 * draftFromProduct. Directions, application rates, signal word, hazard statements, GHS
 * pictograms and precautions come from the product's own label, transcribed in
 * scripts/label-copy (label-copy.json) — copy of the printed label, not approved
 * compliance text. Anything a label doesn't print stays a [bracketed] stand-in so a proof
 * never looks finished when it isn't. Approved label_content rows replace all of this.
 */
const SI = (what: string) => `[${what}: approved copy from compliance]`;

/** One product's copy as printed on its label (scripts/label-copy/README.md). */
interface PrintedCopy {
  dir?: string;
  rates?: { h: string; b: string }[];
  use?: string;
  sig?: string;
  haz?: string[];
  ghs?: string[];
  prev?: string;
  resp?: string;
  eyes?: string;
  skin?: string;
  swallow?: string;
  inhale?: string;
  stor?: string;
  disp?: string;
  keep?: string;
  nothaz?: boolean;
  note?: string;
}
const PRINTED = labelCopy as Record<string, PrintedCopy>;
export const hasPrintedCopy = (id: string) => id in PRINTED;

const NOT_HAZ = "Product is not classified as hazardous under 29 CFR 1910.1200.";

/** CDI's standard Conditions of Sale (from the Super K label, rev 10 26 26). */
export const CDI_CONDITIONS_OF_SALE =
  "Seller warrants that products will be labeled as required under state and federal law and that they conform to the label description. Any non-conformance must be reported in writing to Seller within thirty (30) days after purchase as a prerequisite to maintaining any claim against Seller. Buyer agrees to inspect all products purchased immediately upon delivery. THE SELLER'S LIABILITY ON THIS WARRANTY IS LIMITED IN AMOUNT TO THE PURCHASE PRICE OF THE PRODUCT. THIS WARRANTY IS IN LIEU OF ALL OTHER WARRANTIES, EXPRESSED OR IMPLIED, INCLUDING WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE. THERE ARE NO WARRANTIES WHICH EXTEND BEYOND THIS STATEMENT.";

export function contentForProduct(p: Product): LabelContent {
  const c = draftFromProduct(p);
  const L = PRINTED[p.id];
  const warranty = c.warranty_text ?? CDI_CONDITIONS_OF_SALE;
  if (!L) {
    return {
      ...c,
      directions: c.directions ?? `{product_name}: ${SI("Directions for use")}`,
      small_plot_rate: c.small_plot_rate ?? SI("Small-plot rate"),
      coverage_per_unit: c.coverage_per_unit ?? SI("Coverage per jug"),
      warranty_text: warranty,
      precautionary: {
        prevention: SI("Prevention statements"),
        response: { general: SI("Response statements") },
        storage: SI("Storage"),
        disposal: SI("Disposal"),
        other: "KEEP OUT OF REACH OF CHILDREN.",
        ...c.precautionary,
      },
      signal_word: c.signal_word ?? "[SIGNAL WORD]",
      hazard_statements: c.hazard_statements.length
        ? c.hazard_statements
        : [SI("Hazard statement")],
      version: "draft",
      review_notes: [
        c.review_notes,
        "No label image to read: directions, hazards and precautions are stand-ins.",
      ]
        .filter(Boolean)
        .join("\n"),
    };
  }
  const notHaz = !!L.nothaz && !L.sig;
  const rates = (L.rates ?? []).map((r) => ({ heading: r.h, body: r.b }));
  return {
    ...c,
    // labels without a directions section print their use notes there, or nothing
    directions: L.dir ?? L.use ?? null,
    // the original label had no rates section: print none
    application_rates: rates,
    use_notes: L.dir ? (L.use ?? null) : null,
    small_plot_rate: null,
    coverage_per_unit: null,
    warranty_text: warranty,
    precautionary: {
      ...(L.prev ? { prevention: L.prev } : {}),
      response: {
        ...(L.resp ? { general: L.resp } : {}),
        ...(L.skin ? { skin: L.skin } : {}),
        ...(L.eyes ? { eyes: L.eyes } : {}),
        ...(L.swallow ? { ingestion: L.swallow } : {}),
        ...(L.inhale ? { inhalation: L.inhale } : {}),
      },
      ...(L.stor ? { storage: L.stor } : {}),
      ...(L.disp ? { disposal: L.disp } : {}),
      other: [L.keep ?? "Keep out of reach of children.", notHaz ? NOT_HAZ : ""]
        .filter(Boolean)
        .join(" "),
    },
    signal_word: L.sig ?? (notHaz ? null : "[SIGNAL WORD]"),
    not_hazardous: notHaz,
    hazard_statements: L.haz ?? [],
    ghs_pictograms: L.ghs ?? [],
    version: "draft",
    review_notes:
      [c.review_notes, L.note && `Label image: ${L.note}`].filter(Boolean).join("\n") || null,
  };
}

const TYPE_WORDS: Record<string, string> = {
  humic: "Humic Acid Soil Amendment",
  "carbon-biostim": "Carbon-Based Biostimulant",
  biostim: "Biostimulant",
  "wetting-agent": "Wetting Agent",
  adjuvant: "Spray Adjuvant",
};

/** Default claims for the chips / line under the name; editable per label. */
export function defaultCopy(p: Product, content: LabelContent): LabelCopy {
  const liquid = (p.form ?? "liquid") === "liquid";
  const nForms = content.guaranteed_analysis.rows.find((r) => r.symbol === "N")?.children ?? [];
  const slow = nForms.some((c) => c.form.startsWith("Other Water Soluble"));
  return {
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
