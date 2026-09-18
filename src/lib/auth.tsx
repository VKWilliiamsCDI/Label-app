import { useLocation, useNavigate } from "@tanstack/react-router";
import type { Session, SupabaseClient, User } from "@supabase/supabase-js";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { getSupabase } from "./supabase";
import { setTrackingUser } from "./track";
import { checkStaff } from "./insights.functions";

export type AuthStatus = "loading" | "unconfigured" | "signed-out" | "signed-in";

interface AuthContextValue {
  status: AuthStatus;
  user: User | null;
  session: Session | null;
  /** Chemical Dynamics staff (STAFF_EMAILS on the server) — unlocks Insights. */
  staff: boolean;
  /** Resolves to an error message, or null on success. */
  signIn: (email: string, password: string) => Promise<string | null>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * The partner portal can hand a signed-in rep straight into Product Match by
 * linking to `/#access_token=…&refresh_token=…`. Consume those tokens once,
 * then scrub them from the address bar.
 */
async function consumeHandoff(client: SupabaseClient) {
  const raw = window.location.hash.startsWith("#") ? window.location.hash.slice(1) : "";
  if (!raw) return;
  const params = new URLSearchParams(raw);
  const access_token = params.get("access_token");
  const refresh_token = params.get("refresh_token");
  if (!access_token || !refresh_token) return;
  const { error } = await client.auth.setSession({ access_token, refresh_token });
  if (error) console.warn("Partner sign-in hand-off failed:", error.message);
  window.history.replaceState(null, "", window.location.pathname + window.location.search);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [session, setSession] = useState<Session | null>(null);
  const [staff, setStaff] = useState(false);

  // keep usage tracking and the staff flag in step with the session
  useEffect(() => {
    setTrackingUser(session?.user.id ?? null, session?.user.email ?? null);
    if (!session) {
      setStaff(false);
      return;
    }
    let cancelled = false;
    checkStaff({ data: { accessToken: session.access_token } })
      .then((r) => {
        if (!cancelled) setStaff(r.staff);
      })
      .catch(() => {
        if (!cancelled) setStaff(false);
      });
    return () => {
      cancelled = true;
    };
  }, [session]);

  useEffect(() => {
    const client = getSupabase();
    if (!client) {
      setStatus("unconfigured");
      return;
    }
    let unsubscribe = () => {};
    let cancelled = false;
    (async () => {
      await consumeHandoff(client);
      const { data } = await client.auth.getSession();
      if (cancelled) return;
      setSession(data.session);
      setStatus(data.session ? "signed-in" : "signed-out");
      const { data: sub } = client.auth.onAuthStateChange((_event, next) => {
        setSession(next);
        setStatus(next ? "signed-in" : "signed-out");
      });
      unsubscribe = () => sub.subscription.unsubscribe();
    })();
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      session,
      staff,
      user: session?.user ?? null,
      signIn: async (email, password) => {
        const client = getSupabase();
        if (!client) return "Partner login isn't configured on this site yet.";
        const { error } = await client.auth.signInWithPassword({ email: email.trim(), password });
        if (!error) return null;
        if (/invalid login credentials/i.test(error.message))
          return "That email and password don't match a partner account.";
        if (/email not confirmed/i.test(error.message))
          return "Confirm your email address first — check your inbox for the link from Chemical Dynamics.";
        return error.message;
      },
      signOut: async () => {
        await getSupabase()?.auth.signOut();
      },
    }),
    [status, session, staff],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}

/** Only allow same-origin paths as a post-login destination. */
export function safeNext(next: unknown): string {
  return typeof next === "string" && next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

/** Wrap partner-only content. Sends signed-out visitors to /login and back again afterwards. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  // Capture the destination once: the location changes mid-transition and must not feed back into `next`.
  const [target] = useState(() => location.pathname + location.searchStr);

  useEffect(() => {
    if (status === "signed-out" || status === "unconfigured") {
      void navigate({ to: "/login", search: { next: target }, replace: true });
    }
  }, [status, navigate, target]);

  if (status === "signed-in") return <>{children}</>;
  return (
    <div className="py-24 text-center text-sm text-ink-3">
      {status === "loading" ? "Checking your partner sign-in…" : "Redirecting to partner sign-in…"}
    </div>
  );
}
