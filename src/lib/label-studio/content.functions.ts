import { createServerFn } from "@tanstack/react-start";
import { byId } from "@/data/products";
import { verify } from "@/lib/insights.functions";
import { approvalProblems, cleanContent } from "./content-rules";
import type { LabelContent } from "./types";

/**
 * Compliance review and approval of label_content.
 *
 * - Staff can read the approved text (the builder prints it without the DRAFT PROOF mark).
 * - People in COMPLIANCE_EMAILS can edit drafts and approve them. The server stamps
 *   approved_by (their email) and approved_at; the label_content_snapshot trigger copies
 *   each approved version into label_content_versions.
 * - The builder prints a product's latest approved *version*, so putting the current row
 *   back into draft for a revision doesn't pull an approved label out of print.
 */
const complianceEmails = () =>
  (process.env["COMPLIANCE_EMAILS"] ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

const MISSING_TABLES =
  "The Label Studio tables aren't in the database yet: run the migrations in supabase/migrations.";
const dbError = (message: string) =>
  /does not exist|schema cache/i.test(message) ? MISSING_TABLES : message;

const token = (input: unknown) => {
  const t = (input as { accessToken?: unknown } | null)?.accessToken;
  if (typeof t !== "string" || t.length < 20) throw new Error("Sign in first.");
  return t;
};
const productIdOf = (input: unknown) => {
  const id = (input as { productId?: unknown } | null)?.productId;
  if (typeof id !== "string" || !byId(id)) throw new Error("Unknown product.");
  return id;
};

type Fail = { ok: false; error: string };

async function caller(accessToken: string, needCompliance: boolean) {
  const v = await verify(accessToken);
  if ("error" in v) return { ok: false, error: v.error } as Fail;
  if (!v.staff) return { ok: false, error: "Label Studio is for Chemical Dynamics staff." } as Fail;
  if (needCompliance && !complianceEmails().includes(v.email))
    return { ok: false, error: "Only compliance staff can edit or approve label text." } as Fail;
  if (!v.fullAccess)
    return {
      ok: false,
      error: "Set SUPABASE_SERVICE_ROLE_KEY on the server to load label text.",
    } as Fail;
  return { ok: true, email: v.email, db: v.reader } as const;
}

export interface ApprovedVersion {
  product_id: string;
  version: string;
  approved_by: string;
  approved_at: string;
}

/** Latest approved version of every product, for the builder. */
export const listApprovedContent = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string }) => ({ accessToken: token(input) }))
  .handler(async ({ data }): Promise<Fail | { ok: true; rows: LabelContent[] }> => {
    const c = await caller(data.accessToken, false);
    if (!c.ok) return c;
    const { data: rows, error } = await c.db
      .from("label_content_versions")
      .select("product_id, version, content, approved_by, approved_at")
      .order("approved_at", { ascending: false })
      .limit(5000);
    if (error) return { ok: false, error: dbError(error.message) };
    const latest = new Map<string, LabelContent>();
    for (const r of rows ?? []) {
      if (latest.has(r.product_id)) continue;
      latest.set(r.product_id, {
        ...(r.content as LabelContent),
        product_id: r.product_id,
        version: r.version,
        status: "approved",
        approved_by: r.approved_by,
        approved_at: r.approved_at,
      });
    }
    return { ok: true, rows: [...latest.values()] };
  });

export interface ContentStatus {
  product_id: string;
  status: "draft" | "approved";
  version: string;
  approved_by: string | null;
  approved_at: string | null;
  updated_by: string | null;
  updated_at: string;
}

/** Status of every saved label_content row plus every approved version, for the compliance list. */
export const listContentStatus = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string }) => ({ accessToken: token(input) }))
  .handler(
    async ({
      data,
    }): Promise<Fail | { ok: true; rows: ContentStatus[]; versions: ApprovedVersion[] }> => {
      const c = await caller(data.accessToken, true);
      if (!c.ok) return c;
      const [rows, versions] = await Promise.all([
        c.db
          .from("label_content")
          .select("product_id, status, version, approved_by, approved_at, updated_by, updated_at")
          .limit(5000),
        c.db
          .from("label_content_versions")
          .select("product_id, version, approved_by, approved_at")
          .order("approved_at", { ascending: false })
          .limit(5000),
      ]);
      const error = rows.error ?? versions.error;
      if (error) return { ok: false, error: dbError(error.message) };
      return {
        ok: true,
        rows: (rows.data ?? []) as ContentStatus[],
        versions: (versions.data ?? []) as ApprovedVersion[],
      };
    },
  );

/** One product's saved row (null if none yet) and its approved versions, newest first. */
export const getContent = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string; productId: string }) => ({
    accessToken: token(input),
    productId: productIdOf(input),
  }))
  .handler(
    async ({
      data,
    }): Promise<
      Fail | { ok: true; row: (LabelContent & ContentStatus) | null; versions: ApprovedVersion[] }
    > => {
      const c = await caller(data.accessToken, true);
      if (!c.ok) return c;
      const [row, versions] = await Promise.all([
        c.db.from("label_content").select("*").eq("product_id", data.productId).maybeSingle(),
        c.db
          .from("label_content_versions")
          .select("product_id, version, approved_by, approved_at")
          .eq("product_id", data.productId)
          .order("approved_at", { ascending: false }),
      ]);
      const error = row.error ?? versions.error;
      if (error) return { ok: false, error: dbError(error.message) };
      return {
        ok: true,
        row: (row.data ?? null) as (LabelContent & ContentStatus) | null,
        versions: (versions.data ?? []) as ApprovedVersion[],
      };
    },
  );

/**
 * Save a product's label text. Without `approveAs` it is saved as a draft (an approved row
 * goes back to draft; its approved version stays on file and keeps printing). With
 * `approveAs` it is approved under that version name, stamped with the caller's email.
 */
export const saveContent = createServerFn({ method: "POST" })
  .inputValidator(
    (input: { accessToken: string; productId: string; content: unknown; approveAs?: string }) => {
      const approveAs = (input as { approveAs?: unknown }).approveAs;
      if (approveAs !== undefined && typeof approveAs !== "string")
        throw new Error("Bad version name.");
      return {
        accessToken: token(input),
        productId: productIdOf(input),
        content: (input as { content?: unknown }).content,
        approveAs: approveAs?.trim().slice(0, 40),
      };
    },
  )
  .handler(
    async ({ data }): Promise<Fail | { ok: true; problems?: string[]; row: LabelContent }> => {
      const c = await caller(data.accessToken, true);
      if (!c.ok) return c;
      const content = cleanContent(data.content);
      const now = new Date().toISOString();
      let approval: Pick<LabelContent, "version" | "status" | "approved_by" | "approved_at">;
      if (data.approveAs !== undefined) {
        const problems = approvalProblems(content, data.approveAs);
        if (problems.length) return { ok: false, error: problems.join(" ") };
        const { data: used, error } = await c.db
          .from("label_content_versions")
          .select("version")
          .eq("product_id", data.productId)
          .eq("version", data.approveAs)
          .maybeSingle();
        if (error) return { ok: false, error: dbError(error.message) };
        if (used)
          return {
            ok: false,
            error: `Version ${data.approveAs} was already approved for this product. Use a new version name.`,
          };
        approval = {
          version: data.approveAs,
          status: "approved",
          approved_by: c.email,
          approved_at: now,
        };
      } else {
        approval = { version: "draft", status: "draft", approved_by: null, approved_at: null };
      }
      const row = {
        ...content,
        ...approval,
        product_id: data.productId,
        updated_by: c.email,
        updated_at: now,
      };
      const { data: saved, error } = await c.db
        .from("label_content")
        .upsert(row, { onConflict: "product_id" })
        .select("*")
        .single();
      if (error) return { ok: false, error: dbError(error.message) };
      return { ok: true, row: saved as LabelContent };
    },
  );
