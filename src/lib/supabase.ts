import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Product Match shares the chemicaldynamics.com partner login. Both sites talk
 * to the same Lovable Cloud (Supabase) project, so a rep signs in with the same
 * email and password they use at https://chemicaldynamics.com/auth.
 *
 * Set VITE_PARTNER_SUPABASE_URL and VITE_PARTNER_SUPABASE_PUBLISHABLE_KEY to the
 * values from the chemicaldynamics.com project (see README). The plain
 * VITE_SUPABASE_* names are accepted as a fallback.
 */
const env = import.meta.env as Record<string, string | undefined>;
const url = env["VITE_PARTNER_SUPABASE_URL"] || env["VITE_SUPABASE_URL"];
const key =
  env["VITE_PARTNER_SUPABASE_PUBLISHABLE_KEY"] ||
  env["VITE_SUPABASE_PUBLISHABLE_KEY"] ||
  env["VITE_SUPABASE_ANON_KEY"];

export const authConfigured = Boolean(url && key);

/** Where a rep goes to reset a password or manage their partner account. */
export const PARTNER_SITE = "https://chemicaldynamics.com";
export const PARTNER_AUTH_URL = `${PARTNER_SITE}/auth`;
export const PARTNER_DASHBOARD_URL = `${PARTNER_SITE}/rep-portal/dashboard`;

let client: SupabaseClient | null = null;

/** Browser-only client. Returns null during SSR or when the env vars are missing. */
export function getSupabase(): SupabaseClient | null {
  if (!authConfigured || typeof window === "undefined") return null;
  if (!client) {
    client = createClient(url as string, key as string, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        // The hand-off from the partner portal is handled explicitly in auth.tsx.
        detectSessionInUrl: false,
        storageKey: "cdi-product-match-auth",
      },
    });
  }
  return client;
}
