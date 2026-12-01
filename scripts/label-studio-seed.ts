/**
 * Label Studio seeding. Runs against the partner-portal Supabase project with the
 * service-role key; nothing here ships to the browser.
 *
 *   bun run studio:seed partners path/to/partners_seed.csv [--logos path/to/logo-dir] [--dry-run]
 *   bun run studio:seed content [--dry-run]
 *
 * partners: upserts one row per CSV line, keyed on account_no (name when there
 *   is no account number). A logo cell of "missing" (or empty) leaves logo_path
 *   null. With --logos, each named PNG is uploaded to the private partner-logos
 *   bucket under the same file name.
 * content: inserts a DRAFT label_content row for every catalog product that has
 *   none yet. Existing rows are never touched, so Eric's edits are safe to re-run
 *   over. Gaps the seed found go in review_notes.
 *
 * Env: SUPABASE_SERVICE_ROLE_KEY plus PARTNER_SUPABASE_URL (or SUPABASE_URL /
 * VITE_PARTNER_SUPABASE_URL).
 */
import { createClient } from "@supabase/supabase-js";
import { readFileSync, existsSync } from "node:fs";
import { join, basename } from "node:path";
import { PRODUCTS } from "../src/data/products";
import { draftFromProduct } from "../src/lib/label-studio/seed";

const args = process.argv.slice(2);
const cmd = args[0];
const dryRun = args.includes("--dry-run");
const flag = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

function client() {
  const url =
    process.env["PARTNER_SUPABASE_URL"] ||
    process.env["SUPABASE_URL"] ||
    process.env["VITE_PARTNER_SUPABASE_URL"];
  const key = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!url || !key) {
    console.error("Set PARTNER_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (or use --dry-run).");
    process.exit(1);
  }
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** RFC 4180-ish: quoted fields, doubled quotes, commas and newlines inside quotes. */
export function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      out.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    out.push(row);
  }
  return out.filter((r) => r.some((c) => c.trim()));
}

/** CSV header (normalised) → partners column. Unknown headers are reported, not guessed. */
const HEADERS: Record<string, string> = {
  account_no: "account_no",
  account: "account_no",
  account_number: "account_no",
  acct: "account_no",
  acct_no: "account_no",
  name: "name",
  partner: "name",
  partner_name: "name",
  account_name: "name",
  company: "name",
  legal_name: "legal_name",
  logo: "logo_path",
  logo_file: "logo_path",
  logo_path: "logo_path",
  logo_png: "logo_path",
  file: "logo_path",
  filename: "logo_path",
  logo_alt: "logo_alt_path",
  logo_alt_path: "logo_alt_path",
  alt_logo: "logo_alt_path",
  primary: "primary_hex",
  primary_hex: "primary_hex",
  primary_color: "primary_hex",
  secondary: "secondary_hex",
  secondary_hex: "secondary_hex",
  secondary_color: "secondary_hex",
  accent: "accent_hex",
  accent_hex: "accent_hex",
  accent_color: "accent_hex",
  site_colors: "site_colors",
  colors: "site_colors",
  logo_is_light: "logo_is_light",
  light_logo: "logo_is_light",
  street: "street",
  address: "street",
  city: "city",
  state: "state",
  zip: "zip",
  phone: "phone",
  website: "website",
  url: "website",
  site: "website",
  notes: "notes",
  note: "notes",
  status: "notes",
};
const norm = (h: string) =>
  h
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
const hex = (v: string) => {
  const m = v.trim().match(/^#?([0-9a-f]{6})$/i);
  return m ? `#${m[1].toUpperCase()}` : null;
};

async function seedPartners() {
  const file = args[1];
  if (!file || !existsSync(file)) {
    console.error(
      "Usage: bun run studio:seed partners path/to/partners_seed.csv [--logos dir] [--dry-run]",
    );
    process.exit(1);
  }
  const [header, ...lines] = parseCsv(readFileSync(file, "utf8"));
  const cols = header.map((h) => HEADERS[norm(h)]);
  const unknown = header.filter((_, i) => !cols[i]);
  if (unknown.length) console.warn(`Ignoring unknown CSV columns: ${unknown.join(", ")}`);
  if (!cols.includes("name")) {
    console.error(`No partner name column. Headers seen: ${header.join(", ")}`);
    process.exit(1);
  }

  const rows: Record<string, unknown>[] = [];
  const problems: string[] = [];
  for (const line of lines) {
    const r: Record<string, unknown> = { site_colors: [] as string[], logo_is_light: false };
    cols.forEach((col, i) => {
      const v = (line[i] ?? "").trim();
      if (!col || !v) return;
      if (col.endsWith("_hex")) {
        if (/^missing$/i.test(v)) return;
        const h = hex(v);
        if (h) r[col] = h;
        else problems.push(`${line.join(" | ")}: bad ${col} "${v}"`);
      } else if (col === "site_colors")
        r[col] = v
          .split(/[\s;,|]+/)
          .map(hex)
          .filter(Boolean);
      else if (col === "logo_is_light") r[col] = /^(1|y|yes|true|light|white)$/i.test(v);
      else if (col === "logo_path" || col === "logo_alt_path")
        r[col] = /^missing$/i.test(v) ? null : basename(v);
      else r[col] = v;
    });
    if (!r["name"]) continue;
    rows.push(r);
  }
  const withLogo = rows.filter((r) => r["logo_path"]).length;
  console.log(
    `${rows.length} partners, ${withLogo} with a logo, ${rows.length - withLogo} missing.`,
  );
  problems.forEach((p) => console.warn(`  ! ${p}`));
  if (dryRun) {
    console.log(
      JSON.stringify(rows.slice(0, 3), null, 2),
      rows.length > 3 ? `\n… ${rows.length - 3} more` : "",
    );
    return;
  }

  const db = client();
  const logos = flag("--logos");
  if (logos) {
    for (const r of rows) {
      for (const col of ["logo_path", "logo_alt_path"] as const) {
        const name = r[col] as string | undefined;
        if (!name) continue;
        const path = join(logos, name);
        if (!existsSync(path)) {
          console.warn(`  ! logo file not found: ${path}`);
          continue;
        }
        const { error } = await db.storage.from("partner-logos").upload(name, readFileSync(path), {
          upsert: true,
          contentType: name.endsWith(".svg") ? "image/svg+xml" : "image/png",
        });
        if (error) console.warn(`  ! upload ${name}: ${error.message}`);
      }
    }
  }
  // upsert by account_no where present; partners without one are matched on name
  for (const r of rows) {
    const key = r["account_no"] ? "account_no" : "name";
    const { data: found } = await db
      .from("partners")
      .select("id")
      .eq(key, r[key] as string)
      .maybeSingle();
    const { error } = found
      ? await db
          .from("partners")
          .update({ ...r, updated_at: new Date().toISOString() })
          .eq("id", found.id)
      : await db.from("partners").insert(r);
    if (error) console.warn(`  ! ${r["name"]}: ${error.message}`);
  }
  console.log("Partners seeded.");
}

async function seedContent() {
  const drafts = PRODUCTS.map(draftFromProduct);
  const flagged = drafts.filter((d) => d.review_notes);
  console.log(`${drafts.length} draft rows; ${flagged.length} have review notes.`);
  if (dryRun) {
    for (const d of flagged.slice(0, 10))
      console.log(`- ${d.product_id}: ${d.review_notes?.replace(/\n/g, " / ")}`);
    return;
  }
  const db = client();
  const { data: existing, error } = await db.from("label_content").select("product_id");
  if (error) {
    console.error(error.message);
    process.exit(1);
  }
  const have = new Set((existing ?? []).map((r) => r.product_id as string));
  const fresh = drafts.filter((d) => !have.has(d.product_id));
  for (let i = 0; i < fresh.length; i += 100) {
    const { error: e } = await db.from("label_content").insert(fresh.slice(i, i + 100));
    if (e) {
      console.error(e.message);
      process.exit(1);
    }
  }
  console.log(`Inserted ${fresh.length}; left ${have.size} existing rows alone.`);
}

if (cmd === "partners") await seedPartners();
else if (cmd === "content") await seedContent();
else {
  console.error(
    "Usage: bun run studio:seed partners <csv> [--logos dir] [--dry-run] | content [--dry-run]",
  );
  process.exit(1);
}
