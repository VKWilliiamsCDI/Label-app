import { getSupabase } from "./supabase";

/**
 * Usage events → `events` table (see supabase/migrations). Fire-and-forget:
 * tracking must never slow down or break the tool. Rows are readable only by
 * staff (Insights page); a partner can only insert their own.
 *
 *   search        { q, scope, results }
 *   scope         { scope }
 *   label_open    { product_id }
 *   match         { competitor, recognized, mode, weak, top: [product ids], analysis }
 *   request       { kind, product_id }
 */
export type EventName = "search" | "scope" | "label_open" | "match" | "request";

let userId: string | null = null;
let userEmail: string | null = null;
export function setTrackingUser(id: string | null, email: string | null) {
  userId = id;
  userEmail = email;
}

const recent = new Map<string, number>();

export function track(event: EventName, props: Record<string, unknown> = {}) {
  if (typeof window === "undefined") return;
  const supabase = getSupabase();
  if (!supabase || !userId) return;
  // collapse identical events fired within 2s (double clicks, re-renders)
  const key = event + JSON.stringify(props);
  const now = Date.now();
  if ((recent.get(key) ?? 0) > now - 2000) return;
  recent.set(key, now);
  void supabase
    .from("events")
    .insert({ user_id: userId, user_email: userEmail, event, props })
    .then(({ error }) => {
      if (error && !/relation|schema cache|does not exist/i.test(error.message))
        console.warn("track:", error.message);
    });
}

/** Debounced search tracking: logs once the rep stops typing. */
let searchTimer: ReturnType<typeof setTimeout> | undefined;
export function trackSearch(q: string, scope: string, results: number) {
  clearTimeout(searchTimer);
  const query = q.trim().toLowerCase();
  if (query.length < 2) return;
  searchTimer = setTimeout(() => track("search", { q: query, scope, results }), 700);
}
