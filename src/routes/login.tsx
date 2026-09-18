import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { safeNext, useAuth } from "@/lib/auth";
import { PARTNER_AUTH_URL, PARTNER_DASHBOARD_URL } from "@/lib/supabase";

const TITLE = "Partner sign in — Product Match — Chemical Dynamics";

export const Route = createFileRoute("/login")({
  validateSearch: (search: Record<string, unknown>) => ({ next: safeNext(search["next"]) }),
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "robots", content: "noindex" },
      {
        name: "description",
        content: "Sign in with your Chemical Dynamics partner account to use Product Match.",
      },
    ],
  }),
  component: LoginPage,
});

function LoginPage() {
  const { status, signIn } = useAuth();
  const { next } = Route.useSearch();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (status === "signed-in") void navigate({ to: next, replace: true });
  }, [status, next, navigate]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      setError("Enter your email and password.");
      return;
    }
    setBusy(true);
    setError("");
    const msg = await signIn(email, password);
    setBusy(false);
    if (msg) setError(msg);
  };

  return (
    <div className="mx-auto max-w-md px-5 py-14 md:py-20">
      <div className="panel p-6 md:p-8">
        <p className="text-[11px] font-bold tracking-widest text-cdi uppercase">Partner portal</p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight">Sign in to Product Match</h1>
        <p className="mt-2 text-sm text-ink-2">
          Use the same email and password as your chemicaldynamics.com partner account.
        </p>

        {status === "unconfigured" && (
          <div className="mt-5 rounded-lg bg-amber-soft px-3 py-2.5 text-[13px] text-amber">
            Partner login isn't configured on this deployment yet. Set{" "}
            <code>VITE_PARTNER_SUPABASE_URL</code> and{" "}
            <code>VITE_PARTNER_SUPABASE_PUBLISHABLE_KEY</code> to the chemicaldynamics.com project
            values (see the README).
          </div>
        )}

        <form onSubmit={submit} className="mt-5 grid gap-3" noValidate>
          <label className="block text-xs font-semibold text-ink-2">
            Email
            <input
              className="input mt-1"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={busy || status === "unconfigured"}
            />
          </label>
          <label className="block text-xs font-semibold text-ink-2">
            Password
            <input
              className="input mt-1"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={busy || status === "unconfigured"}
            />
          </label>
          {error && (
            <div className="rounded-lg bg-amber-soft px-3 py-2 text-[13px] text-amber">{error}</div>
          )}
          <button
            type="submit"
            className="btn-primary mt-1"
            disabled={busy || status === "unconfigured" || status === "loading"}
          >
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>

        <div className="mt-5 flex flex-col gap-1.5 border-t border-line pt-4 text-[13px] text-ink-2">
          <a className="font-semibold text-cdi hover:underline" href={PARTNER_AUTH_URL}>
            Forgot your password? Reset it on chemicaldynamics.com
          </a>
          <a className="hover:underline" href={PARTNER_DASHBOARD_URL}>
            Back to the partner dashboard
          </a>
        </div>
      </div>
      <p className="mt-5 text-center text-xs text-ink-3">
        Not a Chemical Dynamics partner yet? Call 1-813-752-4950 to get set up.
      </p>
    </div>
  );
}
