/**
 * Bulk label import.
 *
 *   bun run import:labels            # read every new file in labels-inbox/
 *   bun run import:labels --dry-run  # list what would be read, no API calls
 *   bun run import:labels --force    # ignore the extraction cache and re-read everything
 *
 * What it does with a folder full of label files (images or PDFs):
 *   1. Reads each one with Claude: product identity, guaranteed analysis, label text,
 *      and whether the file is a finished label, a plain fertilizer tag, a printer's
 *      proof, or not a label at all.
 *   2. Drops proofs and non-labels.
 *   3. Collapses versions of the same product (same brand + name / grade) to one file,
 *      keeping the newest printed revision, then the newest file.
 *   4. Never touches products already in src/data/products.ts — those are the
 *      current versions. A file that matches an existing product is reported and skipped.
 *   5. Sets turf vs ag from the brand: CEIA / Verdant / Heron / FLITE are turf,
 *      SOAR / Dyna-Flo / Dyna Gold / DynaZone / Dyna Green / Dyna-Gro are ag branded,
 *      anything without a CDI brand is a fertilizer tag.
 *   6. Copies the kept label into the app (photos resized to a web-friendly size),
 *      regenerates src/data/imported/index.ts and writes src/data/imported/REPORT.md
 *      saying what was kept, what was skipped and why.
 *
 * labels-inbox/products.csv (optional) pins id / brand / name / grade / listing /
 * segment / type / wt for a file and wins over what was read from the label.
 * Extractions are cached in labels-inbox/.extracted/ so re-runs only pay for new files.
 * Requires ANTHROPIC_API_KEY (or an `ant auth login` profile).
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
  unlinkSync,
} from "node:fs";
import { basename, extname, join, relative, resolve } from "node:path";
import sharp from "sharp";
import {
  BRANDED_PRODUCTS,
  TNO_BRANDS,
  AG_BRANDS,
  type Brand,
  type ProductType,
} from "../src/data/products";
import { FERTILIZER_TAGS } from "../src/data/fertilizerTags";
import { PRODUCT_LABELS } from "../src/data/productLabels";

const ROOT = resolve(import.meta.dir, "..");
const INBOX = join(ROOT, "labels-inbox");
const CACHE = join(INBOX, ".extracted");
const ASSET_DIR = join(ROOT, "src/assets/product-labels/imported");
const PDF_DIR = join(ROOT, "public/labels");
const OUT = join(ROOT, "src/data/imported/index.ts");
const REPORT = join(ROOT, "src/data/imported/REPORT.md");

const args = new Set(process.argv.slice(2));
const DRY = args.has("--dry-run");
const FORCE = args.has("--force");
const CONCURRENCY = 3;
const MAX_PDF_BYTES = 30 * 1024 * 1024; // API request limit is 32 MB
const API_IMAGE_PX = 1800; // longest side sent to the model
const ASSET_IMAGE_PX = 1400; // longest side stored in the app

const IMAGE_EXT = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const OFFICE_EXT = new Set([".docx", ".doc", ".xls", ".xlsx", ".pptx", ".ppt"]);
const BRANDS = [...TNO_BRANDS, ...AG_BRANDS] as Brand[];
const TYPES: ProductType[] = [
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
];

interface Extracted {
  kind: "label" | "tag" | "proof" | "other";
  proof_signs?: string;
  revision?: string | null;
  /** page-1 render written by scripts/prepare-labels.py, relative to labels-inbox/ */
  render?: string;
  /** things the deterministic parser was unsure about */
  warnings?: string[];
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

const PROMPT = `You are cataloguing Chemical Dynamics, Inc. (Plant City, FL) fertilizer label files. Return ONLY a JSON object, no prose:
{"kind":"label"|"tag"|"proof"|"other",
   // label = finished branded product label (CEIA, Verdant, Heron, FLITE, SOAR, Dyna-Flo, Dyna Gold, DynaZone, Dyna Green, Dyna-Gro)
   // tag   = plain fertilizer tag / bulk or private-label grade with no CDI brand family artwork
   // proof = printer's proof or artwork file: crop marks, color bars, "PROOF"/"APPROVAL"/"DRAFT" stamps, dieline, printer notes, signature/approval boxes, watermark
   // other = not a fertilizer label at all
 "proof_signs":string,               // what made you say proof, or ""
 "revision":string|null,             // any revision / version / print date printed on the label (e.g. "5/15/26", "Rev 3", "2015"), else null
 "name":string,                      // product name as printed, WITHOUT the brand family word(s)
 "brand":${JSON.stringify(BRANDS)}.join("|"), // CDI brand family printed on the label; "Miscellaneous" for a plain tag
 "grade":string,                      // e.g. "18-3-6" or "0-0-0 6Ca 10S"
 "type":${JSON.stringify(TYPES)}.join("|"),
 "segment":"tno"|"ag",                // turf & ornamental vs agriculture per the directions for use
 "wt":number|null,                    // pounds per gallon if printed
 "form":"liquid"|"dry",
 "N":number,"P":number,"K":number,"Ca":number,"Mg":number,"S":number,"Fe":number,"Mn":number,"Zn":number,"Cu":number,"B":number,"Mo":number,"Si":number,
 "n_urea":number,"n_amm":number,"n_nitrate":number,"n_srn":number,   // nitrogen breakdown in percent; slow-release / triazone / methylene urea N in n_srn
 "humic":number,"fulvic":number,"molasses":number,"seaweed":number,"amino":number,"polyol":number,"bacillus":number, // non-plant-food ingredients in percent (seaweed 1 if listed without a percent)
 "chelate":string,                    // chelating agent(s) from derived-from, or "none"
 "k_source":string,                   // e.g. "acetate", "thiosulfate", "hydroxide", "phosphate", "chloride", "sulfate", "none"
 "s_source":string,                   // e.g. "thiosulfate", "sulfate", "none"
 "derived":string,                    // the derived-from statement verbatim
 "desc":string,                       // one sentence on what the product is for
 "rates":string}                      // application rates condensed to one line
Rules: nutrient values are TOTAL percent by weight as printed (P as P2O5, K as K2O); 0 when absent; never invent numbers not on the label. Fill every key even for proofs (read the product from the artwork).`;

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/guard/g, "gard")
    .replace(/\bquik\b/g, "quick")
    .replace(/\bmag\b/g, "magnesium")
    .replace(/\bpnut\b/g, "peanut")
    .replace(/\bmicro\b/g, "micronutrient")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex").slice(0, 16);
const num = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : Number(v) || 0);

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name.startsWith(".")) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (
      IMAGE_EXT.has(extname(name).toLowerCase()) ||
      OFFICE_EXT.has(extname(name).toLowerCase()) ||
      extname(name).toLowerCase() === ".pdf"
    )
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

/** Turn "5/15/26", "2015", "Rev 3", "051526" into a sortable number (higher = newer). */
function revisionRank(rev: string | null | undefined, mtimeMs: number): number {
  if (!rev) return mtimeMs / 1e15; // tiny tie-breaker only
  const s = rev.trim();
  let m = s.match(/(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/);
  if (m) {
    const y = +(m[3] as string);
    return (y < 100 ? 2000 + y : y) * 10000 + +(m[1] as string) * 100 + +(m[2] as string);
  }
  m = s.match(/(20\d{2})/);
  if (m) return +(m[1] as string) * 10000;
  m = s.match(/(\d{2})(\d{2})(\d{2})\b/); // 051526 = May 15 2026
  if (m) return (2000 + +(m[3] as string)) * 10000 + +(m[1] as string) * 100 + +(m[2] as string);
  m = s.match(/rev(?:ision)?\.?\s*([a-z]|\d+)/i);
  if (m) {
    const v = m[1] as string;
    return 1e7 + (/\d/.test(v) ? +v : v.toLowerCase().charCodeAt(0) - 96);
  }
  return mtimeMs / 1e15;
}

async function toApiImage(
  file: string,
): Promise<{ data: string; media: "image/jpeg" | "image/png" | "image/webp" }> {
  const img = sharp(file, { failOn: "none" }).rotate();
  const meta = await img.metadata();
  const big =
    (meta.width ?? 0) > API_IMAGE_PX ||
    (meta.height ?? 0) > API_IMAGE_PX ||
    statSync(file).size > 4 * 1024 * 1024;
  if (!big) {
    const ext = extname(file).toLowerCase();
    return {
      data: readFileSync(file).toString("base64"),
      media: ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg",
    };
  }
  const buf = await img
    .resize({ width: API_IMAGE_PX, height: API_IMAGE_PX, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 88 })
    .toBuffer();
  return { data: buf.toString("base64"), media: "image/jpeg" };
}

async function extract(client: Anthropic, file: string): Promise<Extracted | { error: string }> {
  const ext = extname(file).toLowerCase();
  let block: Anthropic.Beta.BetaContentBlockParam;
  if (OFFICE_EXT.has(ext))
    return { error: "Office file — run scripts/prepare-labels.py to convert it first" };
  if (ext === ".pdf") {
    const data = readFileSync(file);
    if (data.length > MAX_PDF_BYTES)
      return {
        error: `PDF is ${(data.length / 1048576).toFixed(0)} MB — export it smaller (or as JPG) and re-run`,
      };
    block = {
      type: "document",
      source: { type: "base64", media_type: "application/pdf", data: data.toString("base64") },
    };
  } else {
    const img = await toApiImage(file);
    block = { type: "image", source: { type: "base64", media_type: img.media, data: img.data } };
  }
  const response = await client.beta.messages.create({
    model: "claude-opus-5",
    max_tokens: 4096,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    messages: [{ role: "user", content: [block, { type: "text", text: PROMPT }] }],
  });
  if (response.stop_reason === "refusal") return { error: "the model declined to read this file" };
  const text = response.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return { error: "no JSON in the model's reply" };
  return JSON.parse(match[0]) as Extracted;
}

async function storeAsset(file: string, outName: string, isPdf: boolean, render?: string) {
  if (render && existsSync(join(INBOX, render))) {
    await sharp(join(INBOX, render), { failOn: "none" })
      .resize({
        width: ASSET_IMAGE_PX,
        height: ASSET_IMAGE_PX,
        fit: "inside",
        withoutEnlargement: true,
      })
      .jpeg({ quality: 80, mozjpeg: true })
      .toFile(join(ASSET_DIR, outName));
    return;
  }
  if (isPdf) {
    copyFileSync(file, join(PDF_DIR, outName));
    return;
  }
  await sharp(file, { failOn: "none" })
    .rotate()
    .resize({
      width: ASSET_IMAGE_PX,
      height: ASSET_IMAGE_PX,
      fit: "inside",
      withoutEnlargement: true,
    })
    .jpeg({ quality: 80, mozjpeg: true })
    .toFile(join(ASSET_DIR, outName));
}

/** How readable a file is as the catalog image: flat/generic art first, then specimen sheets, then container labels. */
function formatScore(rel: string): number {
  const n = rel.toLowerCase();
  if (/proof/.test(n)) return 0;
  if (/flat|generic|web/.test(n)) return 6;
  if (/specimen/.test(n)) return 5;
  if (/\btag\b/.test(n) && /\.pdf$/.test(n)) return 4;
  if (/jug/.test(n)) return 3;
  if (/case/.test(n)) return 2;
  if (/\.(docx?|xlsx?|pptx?)$/.test(n)) return 1;
  return 2;
}

interface Candidate {
  rel: string;
  file: string;
  ex: Extracted;
  row: Record<string, string>;
  brand: Brand;
  name: string;
  grade: string;
  identity: string;
  rank: number;
  mtime: number;
}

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

  // ---- 1. extract (cached) ----
  const client = DRY || !process.env["ANTHROPIC_API_KEY"] ? null : new Anthropic();
  const results = new Map<string, Extracted | { error: string }>();
  let read = 0,
    cached = 0;
  const queue = [...files];
  const worker = async () => {
    for (let file = queue.shift(); file; file = queue.shift()) {
      const rel = relative(INBOX, file).replace(/\\/g, "/");
      const cacheFile = join(CACHE, `${sha(readFileSync(file))}.json`);
      if (!FORCE && existsSync(cacheFile)) {
        results.set(rel, JSON.parse(readFileSync(cacheFile, "utf8")));
        cached++;
        continue;
      }
      if (DRY) {
        console.log(`  would read  ${rel}`);
        continue;
      }
      if (!client) {
        results.set(rel, {
          error:
            "not prepared — run `python3 scripts/prepare-labels.py` (or set ANTHROPIC_API_KEY to read it with Claude)",
        });
        continue;
      }
      let ex: Extracted | { error: string };
      try {
        ex = await extract(client, file);
      } catch (e) {
        ex = { error: e instanceof Error ? e.message : String(e) };
      }
      if (!("error" in ex) || /MB|declined|not a fertilizer/.test(ex.error))
        writeFileSync(cacheFile, JSON.stringify(ex, null, 2));
      console.log(
        `  read        ${rel} → ${"error" in ex ? `error: ${ex.error}` : `${ex.kind}: ${ex.brand} ${ex.name} ${ex.grade}${ex.revision ? ` (${ex.revision})` : ""}`}`,
      );
      results.set(rel, ex);
      read++;
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  if (DRY) {
    console.log(`${cached} cached, ${files.length - cached} to read. Nothing written.`);
    return;
  }

  // ---- 2. classify, dedupe against the catalog and within the inbox ----
  const existing = new Map<string, string>(); // identity -> product id
  const byNameOnly = new Map<string, string | null>(); // norm(name) -> id, or null when ambiguous across brands
  for (const p of [...BRANDED_PRODUCTS, ...FERTILIZER_TAGS]) {
    existing.set(norm(`${p.brand} ${p.name}`), p.id);
    existing.set(norm(`${p.brand} ${p.grade}`), p.id);
    existing.set(norm(`${p.brand} ${p.name} ${p.grade}`), p.id);
    // "12-0-0-6 Fe Turf & Ornamental" also answers to "12-0-0 6 Fe" / "12-0-0-6"
    const gradeish = norm(p.name)
      .replace(/\b(plus|turf|ornamental|fe|iron)\b/g, "")
      .trim();
    if (gradeish && /\d/.test(gradeish)) existing.set(norm(`${p.brand} ${gradeish}`), p.id);
    const bare = norm(p.name);
    byNameOnly.set(bare, byNameOnly.has(bare) ? null : p.id);
  }
  const STOP = new Set([
    "w",
    "with",
    "minors",
    "mix",
    "label",
    "the",
    "and",
    "of",
    "for",
    "liquid",
    "solution",
    "tag",
  ]);
  const tokens = (str: string) =>
    new Set(
      norm(str.replace(/\([^)]*\)/g, " "))
        .split(" ")
        .filter((t) => t && !STOP.has(t)),
    );
  const subset = (a: Set<string>, b: Set<string>) => a.size > 0 && [...a].every((t) => b.has(t));
  const NUTS = ["N", "P", "K", "Ca", "Mg", "S", "Fe", "Mn", "Zn", "Cu", "B", "Mo", "Si"] as const;
  const sameAnalysis = (ex: Extracted, p: (typeof BRANDED_PRODUCTS)[number]) => {
    let nonzero = 0;
    for (const k of NUTS) {
      const a = num(ex[k]),
        b = num(p[k]);
      if (Math.abs(a - b) > Math.max(0.05, 0.06 * Math.max(a, b))) return false;
      if (a > 0) nonzero++;
    }
    return nonzero >= 1;
  };
  /** Same product already in the catalog? Name tokens one way or the other, or the same brand with the same guaranteed analysis. */
  const looseExisting = (brand: Brand, name: string, ex: Extracted): string | undefined => {
    const t = tokens(name);
    for (const p of [...BRANDED_PRODUCTS, ...FERTILIZER_TAGS]) {
      if (p.brand !== brand) continue;
      const pt = tokens(p.name);
      // file name adds only numbers to the catalog name ("Iron Heavy 526") → same product; extra words ("pHylo Plus") → different product
      const extra = [...t].filter((x) => !pt.has(x));
      if (subset(t, pt) || (subset(pt, t) && extra.every((x) => /^\d/.test(x)))) return p.id;
      if (
        sameAnalysis(ex, p) &&
        ((brand !== "Miscellaneous" && (p.listing ?? "branded") === "branded") || subset(t, pt))
      )
        return p.id;
    }
    return undefined;
  };
  const existingIds = new Set([...BRANDED_PRODUCTS, ...FERTILIZER_TAGS].map((p) => p.id));

  const report: {
    kept: string[];
    review: string[];
    held: string[];
    existing: string[];
    versions: string[];
    proofs: string[];
    other: string[];
    errors: string[];
  } = {
    kept: [],
    review: [],
    held: [],
    existing: [],
    versions: [],
    proofs: [],
    other: [],
    errors: [],
  };
  const groups = new Map<string, Candidate[]>();
  /** existing catalog products that have no label image yet → best inbox file to show for them */
  const imageForExisting = new Map<
    string,
    { rel: string; file: string; render: string; name: string; score: number }
  >();

  for (const file of files) {
    const rel = relative(INBOX, file).replace(/\\/g, "/");
    const ex = results.get(rel);
    if (!ex) continue;
    if ("error" in ex) {
      report.errors.push(`${rel} — ${ex.error}`);
      continue;
    }
    const row = csv.get(rel) ?? csv.get(basename(rel)) ?? {};
    const kind =
      row["listing"] === "tag" ? "tag" : row["listing"] === "branded" ? "label" : ex.kind;
    if (kind === "proof") {
      report.proofs.push(`${rel} — ${ex.proof_signs || "proof artwork"} (${ex.brand} ${ex.name})`);
      continue;
    }
    if (kind === "other") {
      report.other.push(`${rel} — not a fertilizer label`);
      continue;
    }
    const brandRaw = (row["brand"] || ex.brand || "Miscellaneous") as Brand;
    const brand: Brand = BRANDS.includes(brandRaw) ? brandRaw : "Miscellaneous";
    const name = row["name"] || ex.name || basename(rel, extname(rel));
    const grade = row["grade"] || ex.grade || "";
    const identity = norm(`${brand} ${name}`);
    const nameish = norm(name)
      .replace(/\b(plus|turf|ornamental|fe|iron|w|with|minors)\b/g, "")
      .trim();
    const hit =
      existing.get(identity) ??
      existing.get(norm(`${brand} ${name} ${grade}`)) ??
      existing.get(
        norm(`${brand} ${grade}`) === norm(`${brand} ${name}`) || name === grade
          ? norm(`${brand} ${grade}`)
          : "",
      ) ??
      (nameish && /\d/.test(nameish) ? existing.get(norm(`${brand} ${nameish}`)) : undefined) ??
      (brand === "Miscellaneous" && norm(name).length >= 5
        ? (byNameOnly.get(norm(name)) ?? undefined)
        : undefined) ??
      (ex.kind !== "tag" ? looseExisting(brand, name, ex) : undefined) ??
      (existingIds.has(slug(`${brand === "Miscellaneous" ? "tag" : brand} ${name}`))
        ? slug(`${brand === "Miscellaneous" ? "tag" : brand} ${name}`)
        : undefined);
    if (hit && !row["id"]) {
      report.existing.push(`${rel} — already in the catalog as ${hit} (kept the catalog version)`);
      if (!PRODUCT_LABELS[hit] && ex.render) {
        const prev = imageForExisting.get(hit);
        const score = formatScore(rel) * 1e6 + statSync(file).mtimeMs / 1e9;
        if (!prev || score > prev.score)
          imageForExisting.set(hit, { rel, file, render: ex.render, name: ex.name, score });
      }
      continue;
    }
    if ((ex.warnings ?? []).length && !row["id"] && !row["grade"]) {
      report.held.push(`${rel} — ${(ex.warnings ?? []).join("; ")}`);
      continue;
    }
    const mtime = statSync(file).mtimeMs;
    const cand: Candidate = {
      rel,
      file,
      ex,
      row,
      brand,
      name,
      grade,
      identity: row["id"] || identity,
      rank: revisionRank(ex.revision, mtime),
      mtime,
    };
    groups.set(cand.identity, [...(groups.get(cand.identity) ?? []), cand]);
  }

  // ---- 2b. merge groups that are really one product: same brand, same words, identical analysis ----
  const sig = (c: Candidate) =>
    `${c.brand}|${[...tokens(c.name)]
      .filter((t) => !/\d/.test(t))
      .sort()
      .join(" ")}|${NUTS.map((k) => num(c.ex[k]).toFixed(2)).join(",")}`;
  const bySig = new Map<string, string>();
  for (const [key, cands] of [...groups.entries()]) {
    const first = cands[0];
    if (!first || !NUTS.some((k) => num(first.ex[k]) > 0)) continue;
    const sg = sig(first);
    const target = bySig.get(sg);
    if (target && target !== key) {
      const into = groups.get(target)!;
      for (const c of cands) {
        c.identity = target;
        into.push(c);
      }
      groups.delete(key);
      report.versions.push(
        `${cands.map((c) => c.rel).join(", ")} — same analysis and wording as ${into[0]!.rel}; treated as one product`,
      );
    } else bySig.set(sg, key);
  }

  // ---- 2c. the asset folders are fully generated: start clean so renamed ids leave no orphans ----
  for (const dir of [ASSET_DIR, PDF_DIR]) {
    for (const name of readdirSync(dir))
      if (/\.(jpe?g|png|webp|pdf)$/i.test(name)) unlinkSync(join(dir, name));
  }

  // ---- 3. keep the newest of each group and write products ----
  const products: Record<string, unknown>[] = [];
  const labels: { id: string; file: string; pdf: boolean; officialName: string }[] = [];
  const usedIds = new Set<string>();
  for (const [, cands] of groups) {
    cands.sort(
      (a, b) =>
        Math.floor(b.rank / 10000) - Math.floor(a.rank / 10000) || // newer year first
        formatScore(b.rel) - formatScore(a.rel) || // then the most readable format
        b.rank - a.rank ||
        b.mtime - a.mtime,
    );
    const [best, ...rest] = cands as [Candidate, ...Candidate[]];
    for (const r of rest)
      report.versions.push(
        `${r.rel} — older version of ${best.rel}${r.ex.revision ? ` (${r.ex.revision} vs ${best.ex.revision ?? "undated"})` : ""}`,
      );
    const { ex, row, brand, name, grade } = best;
    let id = row["id"] || slug(`${brand === "Miscellaneous" ? "tag" : brand} ${name}`);
    while (usedIds.has(id) || existingIds.has(id)) id += "-2";
    usedIds.add(id);
    // A plain tag is a tag whatever the brand; a Miscellaneous product with real label art stays "branded" like Citra-Guard XP or pHylo already are.
    const isTag = row["listing"] === "tag" || (row["listing"] !== "branded" && ex.kind === "tag");
    const segment =
      row["segment"] === "tno" || row["segment"] === "ag"
        ? row["segment"]
        : (TNO_BRANDS as Brand[]).includes(brand)
          ? "tno"
          : (AG_BRANDS as Brand[]).includes(brand) && brand !== "Miscellaneous"
            ? "ag"
            : ex.segment === "tno"
              ? "tno"
              : "ag";
    const wt = row["wt"] ? Number(row["wt"]) : ex.wt;
    const ext = extname(best.file).toLowerCase();
    const hasRender = !!ex.render && existsSync(join(INBOX, ex.render));
    const isPdf = ext === ".pdf" && !hasRender;
    const outName = `${id}${isPdf ? ".pdf" : ".jpg"}`;
    products.push({
      id,
      brand,
      name,
      grade,
      type: TYPES.includes((row["type"] || ex.type) as ProductType)
        ? row["type"] || ex.type
        : "npk",
      segment,
      listing: isTag ? "tag" : "branded",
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
      src: `Label file ${best.rel}${ex.revision ? ` (${ex.revision})` : ""}${row["notes"] ? ` — ${row["notes"]}` : ""}`,
    });
    await storeAsset(best.file, outName, isPdf, ex.render);
    labels.push({ id, file: outName, pdf: isPdf, officialName: name });
    report.kept.push(
      `${best.rel} → **${id}** · ${brand} ${name} · ${grade} · ${isTag ? "tag" : "branded"} · ${segment}${wt ? ` · ${wt} lb/gal` : " · lb/gal unknown"}`,
    );
    for (const w of ex.warnings ?? []) report.review.push(`${id} (${best.rel}) — ${w}`);
    if (
      !Object.values(ex).some((v, i) => typeof v === "number" && v > 0 && i > 0) &&
      ex.kind !== "tag"
    )
      report.review.push(`${id} (${best.rel}) — no analysis values were read; check the label`);
  }

  // ---- 3b. label images for catalog products that had none ----
  const attached: string[] = [];
  for (const [id, best] of imageForExisting) {
    const outName = `${id}.jpg`;
    await storeAsset(best.file, outName, false, best.render);
    labels.push({ id, file: outName, pdf: false, officialName: best.name });
    attached.push(`${best.rel} → label image for existing product **${id}**`);
  }

  // ---- 4. write generated module + report ----
  const images = labels.filter((l) => !l.pdf);
  const imports = images.map(
    (l, i) => `import label${i} from "@/assets/product-labels/imported/${l.file}"; // ${l.id}`,
  );
  const labelLines = labels.map((l) => {
    const image = l.pdf ? '""' : `label${images.indexOf(l)}`;
    return `  ${JSON.stringify(l.id)}: { image: ${image}${l.pdf ? `, pdf: "/labels/${l.file}"` : ""}, officialName: ${JSON.stringify(l.officialName)}, sourceUrl: "" },`;
  });
  writeFileSync(
    OUT,
    `// GENERATED by \`bun run import:labels\` — do not edit by hand. Re-run the import instead.
// Products and label files read from labels-inbox/. Review REPORT.md, then commit this file with the assets it references.
import type { Product } from "../products";
import type { ProductLabelAsset } from "../productLabels";
${imports.join("\n")}

export const IMPORTED_PRODUCTS: Product[] = ${JSON.stringify(products, null, 1)};

export const IMPORTED_LABELS: Record<string, ProductLabelAsset> = {
${labelLines.join("\n")}
};
`,
  );
  const section = (title: string, lines: string[]) =>
    lines.length
      ? `## ${title} (${lines.length})\n\n${lines.map((l) => `- ${l}`).join("\n")}\n\n`
      : "";
  writeFileSync(
    REPORT,
    `# Label import report\n\nGenerated ${new Date().toISOString()} from ${files.length} file(s) in labels-inbox/.\n\n` +
      section("Added to the catalog", report.kept) +
      section("Review — the parser was unsure about these", report.review) +
      section(
        "Held back — the label's printed grade disagrees with its analysis table (fix the tag, or add a products.csv row with id + grade to force it in)",
        report.held,
      ) +
      section("Label images attached to catalog products that had none", attached) +
      section("Skipped — already in the catalog (catalog version kept)", report.existing) +
      section("Skipped — older version of a file that was kept", report.versions) +
      section("Skipped — printer's proofs", report.proofs) +
      section("Skipped — not a label", report.other) +
      section("Could not read", report.errors),
  );
  console.log(
    `Read ${read}, cached ${cached}. Added ${products.length}; skipped ${report.existing.length} existing, ${report.versions.length} older versions, ${report.proofs.length} proofs, ${report.other.length} non-labels, ${report.errors.length} errors.`,
  );
  console.log(
    `Wrote ${relative(ROOT, OUT)} and ${relative(ROOT, REPORT)}. Review the report, run \`bunx tsc --noEmit\`, then commit with the copied label files.`,
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
