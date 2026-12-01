import { createServerFn } from "@tanstack/react-start";
import { verify } from "@/lib/insights.functions";
import type { LabelJob } from "./types";

/**
 * Label Studio is staff-only. The pages hide themselves from non-staff, but the
 * real gate is here: every server function re-checks the caller's email against
 * STAFF_EMAILS (and COMPLIANCE_EMAILS for label_content edits) before using the
 * service-role client. The tables have no `authenticated` policies, so partners
 * signed in to the same Supabase project can't reach them directly.
 */
const compliance = () =>
  (process.env["COMPLIANCE_EMAILS"] ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

const tokenInput = (input: { accessToken: string }) => {
  if (!input || typeof input.accessToken !== "string" || input.accessToken.length < 20)
    throw new Error("Sign in first.");
  return { accessToken: input.accessToken };
};

export interface StudioAccess {
  staff: boolean;
  compliance: boolean;
  /** false when SUPABASE_SERVICE_ROLE_KEY isn't set: pages can render, data can't load */
  dataReady: boolean;
  error?: string;
}

export const checkStudioAccess = createServerFn({ method: "POST" })
  .inputValidator(tokenInput)
  .handler(async ({ data }): Promise<StudioAccess> => {
    const v = await verify(data.accessToken);
    if ("error" in v) return { staff: false, compliance: false, dataReady: false, error: v.error };
    return {
      staff: v.staff,
      compliance: v.staff && compliance().includes(v.email),
      dataReady: v.fullAccess,
    };
  });

export const listLabelJobs = createServerFn({ method: "POST" })
  .inputValidator(tokenInput)
  .handler(async ({ data }): Promise<{ ok: boolean; error?: string; jobs?: LabelJob[] }> => {
    const v = await verify(data.accessToken);
    if ("error" in v) return { ok: false, error: v.error };
    if (!v.staff) return { ok: false, error: "Label Studio is for Chemical Dynamics staff." };
    if (!v.fullAccess)
      return {
        ok: false,
        error: "Set SUPABASE_SERVICE_ROLE_KEY on the server to load saved jobs.",
      };
    const { data: jobs, error } = await v.reader
      .from("label_jobs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error)
      return {
        ok: false,
        error: /does not exist|schema cache/i.test(error.message)
          ? "The Label Studio tables aren't in the database yet: run supabase/migrations/20261201000000_label_studio.sql."
          : error.message,
      };
    return { ok: true, jobs: (jobs ?? []) as LabelJob[] };
  });
