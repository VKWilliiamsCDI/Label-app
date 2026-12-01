import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";
import { byId } from "@/data/products";

/**
 * Staff-only reporting over the `events` and `requests` tables.
 *
 * Who is staff: emails in STAFF_EMAILS (comma-separated; default Ben).
 * Reading everyone's rows needs SUPABASE_SERVICE_ROLE_KEY on the server; it is
 * never sent to the browser. Without it the page only sees the caller's own rows.
 */
const env = (name: string) => process.env[name] || process.env[`VITE_${name}`] || "";
const staffEmails = () =>
  (process.env["STAFF_EMAILS"] ?? "benc@chemicaldynamics.com")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

function partnerUrlAndKey() {
  return {
    url: env("PARTNER_SUPABASE_URL") || env("SUPABASE_URL"),
    key:
      env("PARTNER_SUPABASE_PUBLISHABLE_KEY") ||
      env("SUPABASE_PUBLISHABLE_KEY") ||
      env("SUPABASE_ANON_KEY"),
  };
}

export async function verify(accessToken: string) {
  const { url, key } = partnerUrlAndKey();
  if (!url || !key) return { error: "Partner login isn't configured on the server yet." } as const;
  const asUser = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
  const { data, error } = await asUser.auth.getUser(accessToken);
  if (error || !data.user) return { error: "Your sign-in has expired — sign in again." } as const;
  const email = (data.user.email ?? "").toLowerCase();
  const staff = staffEmails().includes(email);
  const serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  const reader: SupabaseClient =
    staff && serviceKey
      ? createClient(url, serviceKey, {
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        })
      : asUser;
  return {
    user: data.user,
    email,
    staff,
    reader,
    fullAccess: Boolean(staff && serviceKey),
  } as const;
}

export const checkStaff = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string }) => {
    if (!input || typeof input.accessToken !== "string" || input.accessToken.length < 20)
      throw new Error("Sign in first.");
    return { accessToken: input.accessToken };
  })
  .handler(async ({ data }): Promise<{ staff: boolean }> => {
    const v = await verify(data.accessToken);
    return { staff: "staff" in v ? v.staff : false };
  });

export interface Count {
  key: string;
  label: string;
  count: number;
  extra?: string;
}
export interface RequestRow {
  id: string;
  created_at: string;
  kind: string;
  requester_email: string | null;
  product_name: string | null;
  subject: string;
  status: string;
  routed_to: string;
  emailed: boolean;
}
export interface Insights {
  ok: boolean;
  error?: string;
  fullAccess?: boolean;
  days?: number;
  totals?: {
    events: number;
    reps: number;
    searches: number;
    matches: number;
    weakMatches: number;
    labelOpens: number;
    requests: number;
    openRequests: number;
  };
  daily?: { day: string; events: number; matches: number; searches: number }[];
  topSearches?: Count[];
  topCompetitors?: Count[];
  topProducts?: Count[];
  topOpened?: Count[];
  gaps?: Count[];
  reps?: Count[];
  requests?: RequestRow[];
  requestsByKind?: Count[];
}

type Tally = Map<string, { label: string; count: number; extra?: string }>;
const top = (m: Tally, n = 12): Count[] =>
  [...m.entries()]
    .map(([key, v]) => ({ key, ...v }))
    .sort((a, b) => b.count - a.count)
    .slice(0, n);
const bump = (m: Tally, key: string, label: string, extra?: string) => {
  const cur =
    m.get(key) ?? (extra === undefined ? { label, count: 0 } : { label, count: 0, extra });
  cur.count++;
  m.set(key, cur);
};

export const getInsights = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string; days?: number }) => {
    if (!input || typeof input.accessToken !== "string" || input.accessToken.length < 20)
      throw new Error("Sign in first.");
    const days = [7, 30, 90].includes(Number(input.days)) ? Number(input.days) : 30;
    return { accessToken: input.accessToken, days };
  })
  .handler(async ({ data }): Promise<Insights> => {
    const v = await verify(data.accessToken);
    if ("error" in v) return { ok: false, error: v.error };
    if (!v.staff) return { ok: false, error: "Insights is for Chemical Dynamics staff." };
    const since = new Date(Date.now() - data.days * 86400_000).toISOString();

    const { data: events, error: evErr } = await v.reader
      .from("events")
      .select("created_at, user_id, user_email, event, props")
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(20000);
    if (evErr) return { ok: false, error: `Could not read events: ${evErr.message}` };
    const { data: requests, error: rqErr } = await v.reader
      .from("requests")
      .select(
        "id, created_at, kind, requester_email, product_name, subject, status, routed_to, emailed",
      )
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(500);
    if (rqErr) return { ok: false, error: `Could not read requests: ${rqErr.message}` };

    const daily = new Map<
      string,
      { day: string; events: number; matches: number; searches: number }
    >();
    for (let i = data.days - 1; i >= 0; i--) {
      const day = new Date(Date.now() - i * 86400_000).toISOString().slice(0, 10);
      daily.set(day, { day, events: 0, matches: 0, searches: 0 });
    }
    const searches = new Map(),
      competitors = new Map(),
      products = new Map(),
      opened = new Map(),
      gaps = new Map(),
      reps = new Map();
    const users = new Set<string>();
    let nSearch = 0,
      nMatch = 0,
      nWeak = 0,
      nOpen = 0;
    const name = (id: unknown) => {
      const p = typeof id === "string" ? byId(id) : undefined;
      return p ? `${p.brand} ${p.name}` : String(id);
    };
    for (const e of events ?? []) {
      const props = (e.props ?? {}) as Record<string, unknown>;
      const day = String(e.created_at).slice(0, 10);
      const d = daily.get(day);
      if (d) d.events++;
      if (e.user_id) users.add(String(e.user_id));
      bump(reps, String(e.user_id ?? "?"), String(e.user_email ?? e.user_id ?? "unknown"));
      switch (e.event) {
        case "search":
          nSearch++;
          if (d) d.searches++;
          bump(
            searches,
            String(props["q"] ?? ""),
            String(props["q"] ?? ""),
            `${props["results"] ?? "?"} results · ${props["scope"] ?? ""}`,
          );
          break;
        case "match": {
          nMatch++;
          if (d) d.matches++;
          const comp = String(props["competitor"] || "(unnamed label)");
          bump(
            competitors,
            comp.toLowerCase(),
            comp,
            props["recognized"] ? "known label" : "new label",
          );
          const topIds = Array.isArray(props["top"]) ? (props["top"] as unknown[]) : [];
          if (topIds[0] != null) bump(products, String(topIds[0]), name(topIds[0]));
          if (props["weak"]) {
            nWeak++;
            bump(gaps, comp.toLowerCase(), comp, String(props["analysis"] ?? ""));
          }
          break;
        }
        case "label_open":
          nOpen++;
          bump(opened, String(props["product_id"] ?? ""), name(props["product_id"]));
          break;
        default:
          break;
      }
    }
    const byKind: Tally = new Map();
    for (const r of requests ?? []) bump(byKind, String(r.kind), String(r.kind));
    return {
      ok: true,
      fullAccess: v.fullAccess,
      days: data.days,
      totals: {
        events: events?.length ?? 0,
        reps: users.size,
        searches: nSearch,
        matches: nMatch,
        weakMatches: nWeak,
        labelOpens: nOpen,
        requests: requests?.length ?? 0,
        openRequests: (requests ?? []).filter(
          (r) => r.status === "new" || r.status === "in-progress",
        ).length,
      },
      daily: [...daily.values()],
      topSearches: top(searches),
      topCompetitors: top(competitors),
      topProducts: top(products),
      topOpened: top(opened),
      gaps: top(gaps, 8),
      reps: top(reps, 15),
      requests: (requests ?? []).slice(0, 50) as RequestRow[],
      requestsByKind: top(byKind, 5),
    };
  });
