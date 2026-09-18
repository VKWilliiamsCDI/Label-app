/**
 * Bulk label import.
 *
 *   bun run import:labels            # read every new file in labels-inbox/
 *   bun run import:labels --dry-run  # list what would be read, no API calls
 *   bun run import:labels --force    # ignore the cache and re-read everything
 *
 * For each image / PDF in labels-inbox/ the script asks Claude for the
 * guaranteed analysis and label text, merges any row from labels-inbox/products.csv,
 * copies the file into the app's assets, and regenerates src/data/imported/index.ts.
 * Extractions are cached in labels-inbox/.extracted/ so a re-run only costs new files.
 *
 * Requires ANTHROPIC_API_KEY in the environment (or an `ant auth login` profile).
 */
import Anthropic from "@anthropic-ai/sdk";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
  copyFileSync,
} from "node:fs";
import { basename, extname, join, relative, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const INBOX = join(ROOT, "labels-inbox");
const CACHE = join(INBOX, ".extracted");
const ASSET_DIR = join(ROOT, "src/assets/product-labels/imported");
const PDF_DIR = join(ROOT, "public/labels");
const OUT = join(ROOT, "src/data/imported/index.ts");

const args = new Set(process.argv.slice(2));
const DRY = args.has("--dry-run");
const FORCE = args.has("--force");

const IMAGE_EXT = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const BRANDS = [
  "CEIA",
  "Verdant",
  "Heron",
  "FLITE",
  "Dyna-Flo",
  "DynaZone",
  "Dyna Gold",
  "Dyna-Gro",
  "Dyna Green",
  "SOAR",
  "Miscellaneous",
] as const;
const TYPES = [
  "starter",
  "humic",
  "carbon-biostim",
  "n-k",
  "npk-micro",
  "potassium",
  "n-iron",
  "micro",
  "ornamental",
  "silica",
  "biostim",
  "iron",
  "calcium",
  "nitrogen",
  "npk",
  "pk",
  "wetting-agent",
  "adjuvant",
] as const;

interface Extracted {
  name: string;
  brand: string;
  grade: string;
  type: string;
  segment: "tno" | "ag";
  wt: number | null;
  form: "liquid" | "dry";
  N: number;
  P: number;
  K: number;
  Ca: number;
  Mg: number;
  S: number;
  Fe: number;
  Mn: number;
  Zn: number;
  Cu: number;
  B: number;
  Mo: number;
  Si: number;
  n_urea: number;
  n_amm: number;
  n_nitrate: number;
  n_srn: number;
  humic: number;
  fulvic: number;
  molasses: number;
  seaweed: number;
  amino: number;
  polyol: number;
  bacillus: number;
  chelate: string;
  k_source: string;
  s_source: string;
  derived: string;
  desc: string;
  rates: string;
}

const PROMPT = `You are reading a Chemical Dynamics, Inc. fertilizer label (image or PDF). Return ONLY a JSON object with these keys — no prose:
{"name":string,                       // product name as printed, without the brand family
 "brand":${JSON.stringify(BRANDS)}.join("|"), // CDI brand family printed on the label, or "Miscellaneous" for a plain fertilizer tag
 "grade":string,                      // e.g. "18-3-6" or "0-0-0 6Ca 10S"
 "type":${JSON.stringify(TYPES)}.join("|"),
 "segment":"tno"|"ag",                // turf & ornamental vs agriculture use per the label's directions
 "wt":number|null,                    // pounds per gallon if printed
 "form":"liquid"|"dry",
 "N":number,"P":number,"K":number,"Ca":number,"Mg":number,"S":number,"Fe":number,"Mn":number,"Zn":number,"Cu":number,"B":number,"Mo":number,"Si":number,
 "n_urea":number,"n_amm":number,"n_nitrate":number,"n_srn":number,   // nitrogen breakdown in percent; slow-release / triazone / methylene urea N in n_srn
 "humic":number,"fulvic":number,"molasses":number,"seaweed":number,"amino":number,"polyol":number,"bacillus":number, // non-plant-food ingredients in percent (seaweed 1 if listed without a percent)
 "chelate":string,                    // chelating agent(s) from derived-from, or "none"
 "k_source":string,                   // e.g. "acetate", "thiosulfate", "hydroxide", "phosphate", "chloride", "sulfate", "none"
 "s_source":string,                   // e.g. "thiosulfate", "sulfate", "none"
 "derived":string,                    // the derived-from statement verbatim
 "desc":string,                       // one sentence describing what the product is for
 "rates":string}                      // application rates, condensed to one line
Rules: all nutrient values are TOTAL percent by weight as printed (P as P2O5, K as K2O); use 0 when absent; never invent numbers that are not on the label. If the file is not a fertilizer label return {"error":"not a label"}.`;

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex").slice(0, 16);

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name.startsWith(".")) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (IMAGE_EXT.has(extname(name).toLowerCase()) || extname(name).toLowerCase() === ".pdf")
      out.push(full);
  }
  return out.sort();
}

function readCsv(): Map<string, Record<string, string>> {
  const rows = new Map<string, Record<string, string>>();
  const file = join(INBOX, "products.csv");
  if (!existsSync(file)) return rows;
  const lines = readFileSync(file, "utf8")
    .split(/\r?\n/)
    .filter((l) => l.trim());
  const header = (lines.shift() ?? "").split(",").map((h) => h.trim());
  for (const line of lines) {
    const cells =
      line
        .match(/("([^"]|"")*"|[^,]*)(,|$)/g)
        ?.map((c) => c.replace(/,$/, "").replace(/^"|"$/g, "").replace(/""/g, '"').trim()) ?? [];
    const row: Record<string, string> = {};
    header.forEach((h, i) => {
      if (cells[i]) row[h] = cells[i] as string;
    });
    if (row["file"]) rows.set(row["file"].replace(/\\/g, "/"), row);
  }
  return rows;
}

async function extract(client: Anthropic, file: string): Promise<Extracted | { error: string }> {
  const data = readFileSync(file);
  const ext = extname(file).toLowerCase();
  const block: Anthropic.Beta.BetaContentBlockParam =
    ext === ".pdf"
      ? {
          type: "document",
          source: { type: "base64", media_type: "application/pdf", data: data.toString("base64") },
        }
      : {
          type: "image",
          source: {
            type: "base64",
            media_type:
              ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg",
            data: data.toString("base64"),
          },
        };
  const response = await client.beta.messages.create({
    model: "claude-opus-5",
    max_tokens: 4096,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    messages: [{ role: "user", content: [block, { type: "text", text: PROMPT }] }],
  });
  if (response.stop_reason === "refusal") return { error: "refused" };
  const text = response.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return { error: "no JSON in response" };
  return JSON.parse(match[0]) as Extracted | { error: string };
}

const num = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : Number(v) || 0);

async function main() {
  if (!existsSync(INBOX)) {
    console.error(`No ${relative(ROOT, INBOX)} folder.`);
    process.exit(1);
  }
  const files = walk(INBOX);
  const csv = readCsv();
  console.log(
    `${files.length} label file(s) in ${relative(ROOT, INBOX)}${csv.size ? `, ${csv.size} CSV row(s)` : ""}.`,
  );
  if (!files.length) return;
  mkdirSync(CACHE, { recursive: true });
  if (!DRY) {
    mkdirSync(ASSET_DIR, { recursive: true });
    mkdirSync(PDF_DIR, { recursive: true });
  }

  const client = DRY ? null : new Anthropic();
  const products: Record<string, unknown>[] = [];
  const labels: Record<string, { file: string; pdf: boolean; officialName: string }> = {};
  const seen = new Set<string>();
  let read = 0,
    cached = 0,
    skipped = 0;

  for (const file of files) {
    const rel = relative(INBOX, file).replace(/\\/g, "/");
    const buf = readFileSync(file);
    const cacheFile = join(CACHE, `${sha(buf)}.json`);
    let ex: Extracted | { error: string };
    if (!FORCE && existsSync(cacheFile)) {
      ex = JSON.parse(readFileSync(cacheFile, "utf8"));
      cached++;
    } else if (DRY) {
      console.log(`  would read  ${rel}`);
      continue;
    } else {
      process.stdout.write(`  reading     ${rel} … `);
      try {
        ex = await extract(client!, file);
      } catch (e) {
        console.log("failed");
        console.error(e);
        continue;
      }
      writeFileSync(cacheFile, JSON.stringify(ex, null, 2));
      console.log("error" in ex ? `skipped (${ex.error})` : "ok");
      read++;
    }
    if ("error" in ex) {
      skipped++;
      continue;
    }

    const row = csv.get(rel) ?? csv.get(basename(rel)) ?? {};
    const brand = (row["brand"] || ex.brand) as string;
    const name = row["name"] || ex.name;
    const id = row["id"] || slug(`${brand === "Miscellaneous" ? "tag" : brand} ${name}`);
    if (seen.has(id)) {
      console.warn(`  duplicate id ${id} from ${rel} — set a unique 'id' in products.csv`);
      continue;
    }
    seen.add(id);
    const folderListing = /(^|\/)tags\//.test(rel)
      ? "tag"
      : /(^|\/)branded\//.test(rel)
        ? "branded"
        : undefined;
    const listing =
      row["listing"] || folderListing || (brand === "Miscellaneous" ? "tag" : "branded");
    const wt = row["wt"] ? Number(row["wt"]) : ex.wt;

    products.push({
      id,
      brand: BRANDS.includes(brand as never) ? brand : "Miscellaneous",
      name,
      grade: row["grade"] || ex.grade,
      type: TYPES.includes((row["type"] || ex.type) as never) ? row["type"] || ex.type : "npk",
      segment:
        row["segment"] === "tno" || row["segment"] === "ag"
          ? row["segment"]
          : ex.segment === "tno"
            ? "tno"
            : "ag",
      listing,
      tno_equiv: null,
      wt: typeof wt === "number" && isFinite(wt) && wt > 0 ? wt : null,
      form: ex.form === "dry" ? "dry" : "liquid",
      N: num(ex.N),
      P: num(ex.P),
      K: num(ex.K),
      Ca: num(ex.Ca),
      Mg: num(ex.Mg),
      S: num(ex.S),
      Fe: num(ex.Fe),
      Mn: num(ex.Mn),
      Zn: num(ex.Zn),
      Cu: num(ex.Cu),
      B: num(ex.B),
      Mo: num(ex.Mo),
      Si: num(ex.Si),
      n_urea: num(ex.n_urea),
      n_amm: num(ex.n_amm),
      n_nitrate: num(ex.n_nitrate),
      n_srn: num(ex.n_srn),
      humic: num(ex.humic),
      fulvic: num(ex.fulvic),
      molasses: num(ex.molasses),
      seaweed: num(ex.seaweed),
      amino: num(ex.amino),
      polyol: num(ex.polyol),
      bacillus: num(ex.bacillus),
      chelate: ex.chelate || "none",
      k_source: ex.k_source || "none",
      s_source: ex.s_source || "none",
      derived: ex.derived || "",
      desc: ex.desc || "",
      rates: ex.rates || "Per label.",
      src: `Label file ${rel}${row["notes"] ? ` — ${row["notes"]}` : ""}`,
    });

    const ext = extname(file).toLowerCase();
    const isPdf = ext === ".pdf";
    const outName = `${id}${isPdf ? ".pdf" : ext === ".png" ? ".png" : ext === ".webp" ? ".webp" : ".jpg"}`;
    if (!DRY) copyFileSync(file, join(isPdf ? PDF_DIR : ASSET_DIR, outName));
    labels[id] = { file: outName, pdf: isPdf, officialName: name };
  }

  if (DRY) {
    console.log(`${cached} cached, ${files.length - cached} to read. Nothing written.`);
    return;
  }

  const imports = Object.entries(labels)
    .filter(([, l]) => !l.pdf)
    .map(
      ([id, l], i) =>
        `import label${i} from "@/assets/product-labels/imported/${l.file}"; // ${id}`,
    );
  const labelLines = Object.entries(labels).map(([id, l]) => {
    const imgIndex = Object.entries(labels)
      .filter(([, x]) => !x.pdf)
      .findIndex(([x]) => x === id);
    const image = l.pdf ? '""' : `label${imgIndex}`;
    const pdf = l.pdf ? `, pdf: "/labels/${l.file}"` : "";
    return `  ${JSON.stringify(id)}: { image: ${image}${pdf}, officialName: ${JSON.stringify(l.officialName)}, sourceUrl: "" },`;
  });
  const out = `// GENERATED by \`bun run import:labels\` — do not edit by hand. Re-run the import instead.
// Products and label files read from labels-inbox/. Review, then commit this file with the assets it references.
import type { Product } from '../products';
import type { ProductLabelAsset } from '../productLabels';
${imports.join("\n")}

export const IMPORTED_PRODUCTS: Product[] = ${JSON.stringify(products, null, 1)};

export const IMPORTED_LABELS: Record<string, ProductLabelAsset> = {
${labelLines.join("\n")}
};
`;
  writeFileSync(OUT, out);
  console.log(
    `Read ${read}, cached ${cached}, skipped ${skipped}. Wrote ${products.length} product(s) to ${relative(ROOT, OUT)}.`,
  );
  console.log(
    "Next: review the generated file (grades, types, segments), run `bunx tsc --noEmit`, then commit it with the copied label files.",
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
