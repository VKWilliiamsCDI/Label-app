import { PRODUCTS, type Product } from "@/data/products";
import { normHeader, parseCsv, toCsv } from "./csv";
import type { LabelSpec } from "./make-label";
import type { SquatDesign } from "./builders/squat-designs";
import { suggestPrimaryAccent, type ImageInfo } from "./palette-from-image";

/**
 * Bulk import: one CSV row = one partner label. Columns are matched by name
 * (any case/spacing, common aliases); only `partner` is required when the
 * page's defaults supply the product and size.
 */

const ALIASES: Record<string, string[]> = {
  partner: ["partner", "partner_name", "name", "account_name", "company", "customer", "brand"],
  product: ["product", "cdi_product", "product_id", "cdi_product_id", "base_product"],
  label_name: ["label_name", "partner_product_name", "product_name", "label", "name_on_label"],
  primary: [
    "primary",
    "primary_hex",
    "main",
    "main_color",
    "main_hex",
    "color_1",
    "hex_1",
    "color1",
    "hex1",
  ],
  accent: ["accent", "accent_hex", "accent_color", "color_2", "hex_2", "color2", "hex2"],
  format: ["format", "size", "label_size", "shape"],
  design: ["design", "squat_design", "layout", "style", "template"],
  claims: ["claims", "chips", "badges"],
  jug_gal: ["jug_gal", "jug_size", "jug_size_gal", "jug", "gallons", "gal"],
  upc: ["upc", "upc_a", "barcode"],
  logo: ["logo", "logo_file", "logo_path", "logo_filename", "logo_png", "file", "filename"],
  street: ["street", "address", "address_1", "street_address"],
  city: ["city", "city_line", "city_state_zip", "address_2"],
  phone: ["phone", "telephone"],
  website: ["website", "url", "site", "web"],
  tagline: ["tagline"],
  headline: ["headline"],
  product_type: ["product_type", "type"],
  secondary_claim: ["secondary_claim", "claim"],
  sample: ["sample", "mock", "sample_mode"],
};

export const TEMPLATE_COLUMNS = [
  "partner",
  "product",
  "label_name",
  "primary",
  "accent",
  "format",
  "design",
  "jug_gal",
  "upc",
  "logo",
  "street",
  "city",
  "phone",
  "website",
  "tagline",
  "headline",
  "claims",
  "sample",
];

export function templateCsv(): string {
  const rows: Record<string, string>[] = [
    {
      partner: "Merit Seed Co.",
      product: "Heron 18-3-6",
      label_name: "Merit Wildlife & Forage 18-3-6",
      primary: "#7A1E30",
      accent: "#E8A824",
      format: "tall",
      jug_gal: "2.5",
      logo: "merit.png",
      street: "100 Farm Rd",
      city: "Valdosta, GA 31601",
      phone: "555-0100",
      website: "meritseed.example",
      sample: "no",
    },
    {
      partner: "Plot Twist",
      product: "dz-18-3-6",
      label_name: "Plant Juice",
      primary: "#1D7A5F",
      accent: "#F08020",
      format: "squat",
      design: "cards",
      jug_gal: "2.5",
      upc: "012345678905",
      logo: "plot-twist.png",
      claims: "Foliar feed | Slow-release N | Made for food plots",
      sample: "yes",
    },
  ];
  return toCsv([TEMPLATE_COLUMNS, ...rows.map((r) => TEMPLATE_COLUMNS.map((c) => r[c] ?? ""))]);
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** every way a person might write a product → products */
const PRODUCT_INDEX = (() => {
  const idx = new Map<string, Product[]>();
  const add = (k: string, p: Product) => {
    const key = norm(k);
    if (!key) return;
    const list = idx.get(key) ?? [];
    if (!list.includes(p)) list.push(p);
    idx.set(key, list);
  };
  for (const p of PRODUCTS) {
    add(p.id, p);
    add(p.name, p);
    add(`${p.brand} ${p.name}`, p);
    add(`${p.brand} ${p.name} ${p.grade}`, p);
  }
  return idx;
})();

export function findProduct(text: string): { product?: Product; error?: string } {
  const hits = PRODUCT_INDEX.get(norm(text)) ?? [];
  if (hits.length === 1) return { product: hits[0] as Product };
  if (!hits.length)
    return {
      error: `No CDI product matches "${text}". Use the product id or brand + name, e.g. "Heron 18-3-6".`,
    };
  return {
    error: `"${text}" matches ${hits.length} products (${hits.map((p) => `${p.brand} ${p.name}`).join(", ")}). Add the brand or use the id.`,
  };
}

const hexOf = (v: string) => {
  const m = v.trim().match(/^#?([0-9a-f]{6}|[0-9a-f]{3})$/i);
  if (!m) return null;
  const h = (m[1] ?? "").length === 3 ? (m[1] ?? "").replace(/(.)/g, "$1$1") : (m[1] ?? "");
  return `#${h.toUpperCase()}`;
};

const yes = (v: string) => /^(1|y|yes|true|x|sample|mock)$/i.test(v.trim());

export interface BulkDefaults {
  product: Product;
  format: "tall" | "squat";
  design: SquatDesign;
  jugGal: number | null;
  mock: boolean;
}

/** "2" / "bands" / "header bands", "3" / "panel", "4" / "cards" */
export function designOf(text: string): SquatDesign | null {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  if (/^2\b|band|header/.test(t)) return "bands";
  if (/^3\b|panel|side/.test(t)) return "panel";
  if (/^4\b|card/.test(t)) return "cards";
  return null;
}

export interface BulkRow {
  /** 1-based line in the CSV, header = 1 */
  line: number;
  partner: string;
  spec: LabelSpec | null;
  errors: string[];
  notes: string[];
  logoName: string | null;
}

export interface ParsedCsv {
  rows: string[][];
  keys: (string | null)[];
  unknown: string[];
}

export function readBulkCsv(text: string): ParsedCsv | { error: string } {
  const [header, ...rows] = parseCsv(text);
  if (!header) return { error: "The CSV is empty." };
  const keys = header.map((h) => {
    const n = normHeader(h);
    return Object.entries(ALIASES).find(([, list]) => list.includes(n))?.[0] ?? null;
  });
  if (!keys.includes("partner"))
    return { error: `No partner column. Headers found: ${header.join(", ")}` };
  return { rows, keys, unknown: header.filter((_, i) => !keys[i]) };
}

/** logo file name → image, matched case-insensitively with or without extension */
export function logoLookup(logos: Map<string, ImageInfo>, name: string): ImageInfo | null {
  const n = name.trim().toLowerCase().split(/[\\/]/).pop() ?? "";
  if (!n) return null;
  if (logos.has(n)) return logos.get(n) ?? null;
  const base = n.replace(/\.[a-z0-9]+$/, "");
  for (const [k, v] of logos) if (k.replace(/\.[a-z0-9]+$/, "") === base) return v;
  return null;
}

export function buildRows(
  csv: ParsedCsv,
  defaults: BulkDefaults,
  logos: Map<string, ImageInfo>,
): BulkRow[] {
  return csv.rows.map((cells, i) => {
    const get = (k: string) => {
      const at = csv.keys.indexOf(k);
      return at >= 0 ? (cells[at] ?? "").trim() : "";
    };
    const errors: string[] = [];
    const notes: string[] = [];
    const partner = get("partner");
    if (!partner) errors.push("No partner name.");

    let product = defaults.product;
    const productText = get("product");
    if (productText) {
      const found = findProduct(productText);
      if (found.product) product = found.product;
      else errors.push(found.error ?? "Product not found.");
    }

    const fmtText = get("format").toLowerCase();
    const format = fmtText.startsWith("s")
      ? "squat"
      : fmtText.startsWith("t")
        ? "tall"
        : defaults.format;
    if (fmtText && !/^(s|t)/.test(fmtText))
      notes.push(`Size "${get("format")}" not recognised; used ${defaults.format}.`);

    const designText = get("design");
    const design = designOf(designText) ?? defaults.design;
    if (designText && !designOf(designText))
      notes.push(
        `Design "${designText}" not recognised (use bands, panel or cards); used ${defaults.design}.`,
      );

    const jugText = get("jug_gal");
    const jugNum = jugText ? Number(jugText.replace(/[^\d.]/g, "")) : NaN;
    const jugGal = jugNum > 0 ? jugNum : defaults.jugGal;

    const logoName = get("logo");
    const logo = logoName && !/^missing$/i.test(logoName) ? logoLookup(logos, logoName) : null;
    if (logoName && !/^missing$/i.test(logoName) && !logo)
      notes.push(`Logo file "${logoName}" not uploaded yet.`);
    if (!logoName || /^missing$/i.test(logoName)) notes.push("No logo: a placeholder is drawn.");

    let primary = hexOf(get("primary"));
    let accent = hexOf(get("accent"));
    if (get("primary") && !primary) errors.push(`Main color "${get("primary")}" isn't a hex code.`);
    if (get("accent") && !accent)
      notes.push(`Accent "${get("accent")}" isn't a hex code; ignored.`);
    if ((!primary || !accent) && logo?.colors.length) {
      const s = suggestPrimaryAccent(logo.colors);
      if (!primary && s.primary) {
        primary = s.primary;
        notes.push(`Main color taken from the logo (${primary}).`);
      }
      if (!accent && s.accent) accent = s.accent;
    }
    if (!primary && !get("primary")) errors.push("No main color, and no logo to take one from.");

    const sampleText = get("sample");
    const spec: LabelSpec | null =
      errors.length || !primary
        ? null
        : {
            product,
            labelName: get("label_name") || product.name,
            partner: {
              name: partner,
              primary,
              accent: accent ?? primary,
              street: get("street"),
              cityLine: get("city"),
              phone: get("phone"),
              website: get("website"),
            },
            logo,
            format,
            design,
            jugGal,
            upc: get("upc"),
            mock: sampleText ? yes(sampleText) : defaults.mock,
            front: {
              ...(get("tagline") ? { tagline: get("tagline") } : {}),
              ...(get("headline") ? { headline: get("headline") } : {}),
              ...(get("product_type") ? { productType: get("product_type") } : {}),
              ...(get("secondary_claim") ? { secondaryClaim: get("secondary_claim") } : {}),
              ...(get("claims")
                ? {
                    claims: get("claims")
                      .split(/[|;,]/)
                      .map((c) => c.trim())
                      .filter(Boolean),
                  }
                : {}),
            },
          };
    return {
      line: i + 2,
      partner: partner || "(no name)",
      spec,
      errors,
      notes,
      logoName: logoName || null,
    };
  });
}
