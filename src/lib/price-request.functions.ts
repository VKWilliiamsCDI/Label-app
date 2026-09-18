import { createClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";
import { byId } from "@/data/products";

/**
 * Price requests.
 *
 * A rep asks for a price on a product. If the product has a list price in
 * `product_prices`, the price is emailed straight back to the rep. If not, the
 * request is emailed to the pricing team (PRICE_REQUEST_TO — Ben and David)
 * so they can price it. Every request is logged in the `requests` table.
 *
 * Server-side env: PARTNER_SUPABASE_URL / PARTNER_SUPABASE_PUBLISHABLE_KEY
 * (VITE_ names accepted), RESEND_API_KEY, PRICE_REQUEST_TO, PRICE_REQUEST_FROM.
 */

export interface ListPrice {
  price: number;
  unit: string;
  effective_date: string | null;
  notes: string | null;
}

export interface PriceRequestResult {
  ok: boolean;
  error?: string;
  /** 'rep' = list price sent to the rep, 'pricing' = routed to the pricing team */
  routedTo?: "rep" | "pricing";
  /** true when an email actually went out (RESEND_API_KEY set and accepted) */
  emailed?: boolean;
  /** true when the request was written to price_requests */
  logged?: boolean;
  prices?: ListPrice[];
}

interface PriceRequestInput {
  productId: string;
  accessToken: string;
  quantity?: string;
  note?: string;
}

const env = (name: string) => process.env[name] || process.env[`VITE_${name}`] || "";

const DEFAULT_PRICING_TEAM = ["benc@chemicaldynamics.com"];

function pricingTeam(): string[] {
  const raw = process.env["PRICE_REQUEST_TO"] ?? "";
  const list = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return list.length ? list : DEFAULT_PRICING_TEAM;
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
    process.env["PRICE_REQUEST_FROM"] || "Chemical Dynamics Pricing <pricing@chemicaldynamics.com>";
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to, subject, text, ...(replyTo ? { reply_to: replyTo } : {}) }),
    });
    if (!res.ok) console.error("Price request email failed:", res.status, await res.text());
    return res.ok;
  } catch (error) {
    console.error("Price request email failed:", error);
    return false;
  }
}

const money = (p: ListPrice) =>
  `$${p.price.toFixed(2)} ${p.unit}${p.effective_date ? ` (effective ${p.effective_date})` : ""}${p.notes ? ` — ${p.notes}` : ""}`;

export const requestPrice = createServerFn({ method: "POST" })
  .inputValidator((input: PriceRequestInput) => {
    if (!input || typeof input.productId !== "string" || !input.productId)
      throw new Error("A product is required.");
    if (typeof input.accessToken !== "string" || input.accessToken.length < 20)
      throw new Error("Sign in to request a price.");
    return {
      productId: input.productId,
      accessToken: input.accessToken,
      quantity: typeof input.quantity === "string" ? input.quantity.trim().slice(0, 200) : "",
      note: typeof input.note === "string" ? input.note.trim().slice(0, 1000) : "",
    };
  })
  .handler(async ({ data }): Promise<PriceRequestResult> => {
    const url = env("PARTNER_SUPABASE_URL") || env("SUPABASE_URL");
    const key =
      env("PARTNER_SUPABASE_PUBLISHABLE_KEY") ||
      env("SUPABASE_PUBLISHABLE_KEY") ||
      env("SUPABASE_ANON_KEY");
    if (!url || !key)
      return { ok: false, error: "Partner login isn't configured on the server yet." };

    const product = byId(data.productId);
    if (!product) return { ok: false, error: "Unknown product." };

    // Act as the signed-in rep so row-level security applies.
    const supabase = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { Authorization: `Bearer ${data.accessToken}` } },
    });
    const { data: userData, error: userError } = await supabase.auth.getUser(data.accessToken);
    const user = userData?.user;
    if (userError || !user)
      return { ok: false, error: "Your sign-in has expired — sign in again and retry." };

    const { data: priceRows, error: priceError } = await supabase
      .from("product_prices")
      .select("price, unit, effective_date, notes")
      .eq("product_id", product.id);
    if (priceError) console.warn("product_prices lookup failed:", priceError.message);
    const prices: ListPrice[] = (priceRows ?? []).map((r) => ({
      price: Number(r.price),
      unit: String(r.unit),
      effective_date: r.effective_date ? String(r.effective_date) : null,
      notes: r.notes ? String(r.notes) : null,
    }));

    const productName = `${product.brand} ${product.name} (${product.grade})`;
    const requester = user.email ?? user.id;
    const details = [
      `Product: ${productName}`,
      `Product id: ${product.id}`,
      `Requested by: ${requester}`,
      data.quantity ? `Quantity: ${data.quantity}` : null,
      data.note ? `Note: ${data.note}` : null,
      `Requested: ${new Date().toISOString()}`,
    ]
      .filter(Boolean)
      .join("\n");

    let routedTo: "rep" | "pricing";
    let emailed = false;
    if (prices.length && user.email) {
      routedTo = "rep";
      emailed = await sendEmail(
        [user.email],
        `Price for ${productName}`,
        `Here is the current partner price for ${productName}:\n\n${prices.map(money).join("\n")}\n\n${details}\n\nQuestions? Reply to this email.`,
        pricingTeam()[0],
      );
    } else {
      routedTo = "pricing";
      emailed = await sendEmail(
        pricingTeam(),
        `Price request: ${productName}`,
        `A partner has requested a price.\n\n${details}\n\nReply to this email to send the rep a price.`,
        user.email ?? undefined,
      );
    }

    const { error: insertError } = await supabase.from("requests").insert({
      kind: "price",
      requester_id: user.id,
      requester_email: user.email ?? null,
      product_id: product.id,
      product_name: productName,
      subject: `Price request: ${productName}`,
      details: { quantity: data.quantity || null, note: data.note || null, list_prices: prices },
      routed_to: routedTo,
      emailed,
      status: routedTo === "rep" ? "answered" : "new",
    });
    if (insertError) console.warn("requests insert failed:", insertError.message);

    return { ok: true, routedTo, emailed, logged: !insertError, prices };
  });
