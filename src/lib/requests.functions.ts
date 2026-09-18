import { createClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";
import { byId } from "@/data/products";

/**
 * The general request pipeline: everything a rep asks for that isn't a price
 * (prices go through price-request.functions.ts).
 *
 *   product  — "build me something for this" (a competitor label we can't match,
 *              a custom blend, a new grade) → PRODUCT_REQUEST_TO
 *   question — anything for inside sales → SUPPORT_REQUEST_TO
 *
 * Both fall back to PRICE_REQUEST_TO so nothing is lost while the inboxes are
 * being set up. Every request is logged in the `requests` table.
 */
export type RequestKind = "product" | "question";

export interface SubmitRequestInput {
  kind: RequestKind;
  accessToken: string;
  subject: string;
  /** free-form fields shown in the email and stored as JSON */
  details?: Record<string, string | number | boolean | null>;
  productId?: string;
}

export interface SubmitRequestResult {
  ok: boolean;
  error?: string;
  emailed?: boolean;
  logged?: boolean;
  routedTo?: string;
}

const env = (name: string) => process.env[name] || process.env[`VITE_${name}`] || "";
const list = (raw: string) =>
  raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

function recipients(kind: RequestKind): string[] {
  const fallback = list(process.env["PRICE_REQUEST_TO"] ?? "");
  const specific = list(
    process.env[kind === "product" ? "PRODUCT_REQUEST_TO" : "SUPPORT_REQUEST_TO"] ?? "",
  );
  const to = specific.length ? specific : fallback;
  return to.length ? to : ["benc@chemicaldynamics.com"];
}

async function sendEmail(
  to: string[],
  subject: string,
  text: string,
  replyTo?: string,
): Promise<boolean> {
  const key = process.env["RESEND_API_KEY"];
  if (!key) return false;
  const from =
    process.env["PRICE_REQUEST_FROM"] ||
    "Chemical Dynamics Product Match <pricing@chemicaldynamics.com>";
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to, subject, text, ...(replyTo ? { reply_to: replyTo } : {}) }),
    });
    if (!res.ok) console.error("Request email failed:", res.status, await res.text());
    return res.ok;
  } catch (error) {
    console.error("Request email failed:", error);
    return false;
  }
}

export const submitRequest = createServerFn({ method: "POST" })
  .inputValidator((input: SubmitRequestInput) => {
    if (!input || (input.kind !== "product" && input.kind !== "question"))
      throw new Error("Unknown request type.");
    if (typeof input.accessToken !== "string" || input.accessToken.length < 20)
      throw new Error("Sign in to send a request.");
    const subject = typeof input.subject === "string" ? input.subject.trim().slice(0, 200) : "";
    if (!subject) throw new Error("Tell us what you need.");
    const details: Record<string, string | number | boolean | null> = {};
    for (const [k, v] of Object.entries(input.details ?? {})) {
      if (typeof v === "string") details[k.slice(0, 40)] = v.trim().slice(0, 2000);
      else if (typeof v === "number" || typeof v === "boolean" || v === null)
        details[k.slice(0, 40)] = v;
    }
    return {
      kind: input.kind,
      accessToken: input.accessToken,
      subject,
      details,
      productId: typeof input.productId === "string" ? input.productId : "",
    };
  })
  .handler(async ({ data }): Promise<SubmitRequestResult> => {
    const url = env("PARTNER_SUPABASE_URL") || env("SUPABASE_URL");
    const key =
      env("PARTNER_SUPABASE_PUBLISHABLE_KEY") ||
      env("SUPABASE_PUBLISHABLE_KEY") ||
      env("SUPABASE_ANON_KEY");
    if (!url || !key)
      return { ok: false, error: "Partner login isn't configured on the server yet." };

    const supabase = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { Authorization: `Bearer ${data.accessToken}` } },
    });
    const { data: userData, error: userError } = await supabase.auth.getUser(data.accessToken);
    const user = userData?.user;
    if (userError || !user)
      return { ok: false, error: "Your sign-in has expired — sign in again and retry." };

    const product = data.productId ? byId(data.productId) : undefined;
    const productName = product ? `${product.brand} ${product.name} (${product.grade})` : null;
    const routedTo = data.kind === "product" ? "product" : "support";
    const lines = [
      `Type: ${data.kind === "product" ? "New product / custom blend request" : "Question for inside sales"}`,
      `From: ${user.email ?? user.id}`,
      productName ? `Product: ${productName}` : null,
      `Subject: ${data.subject}`,
      ...Object.entries(data.details).map(([k, v]) =>
        v === null || v === "" ? null : `${k}: ${String(v)}`,
      ),
      `Sent: ${new Date().toISOString()}`,
    ].filter(Boolean);
    const emailed = await sendEmail(
      recipients(data.kind),
      `${data.kind === "product" ? "Product request" : "Question"}: ${data.subject}`,
      `${lines.join("\n")}\n\nReply to this email to answer the rep directly.`,
      user.email ?? undefined,
    );
    const { error: insertError } = await supabase.from("requests").insert({
      kind: data.kind,
      requester_id: user.id,
      requester_email: user.email ?? null,
      product_id: product?.id ?? null,
      product_name: productName,
      subject: data.subject,
      details: data.details,
      routed_to: routedTo,
      emailed,
      status: "new",
    });
    if (insertError) console.warn("requests insert failed:", insertError.message);
    return { ok: true, emailed, logged: !insertError, routedTo };
  });
