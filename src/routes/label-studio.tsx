import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { RequireAuth } from "@/lib/auth";
import { useStudioAccess } from "@/lib/label-studio/use-studio-access";

/** Staff-only shell for every /label-studio page. */
export const Route = createFileRoute("/label-studio")({
  head: () => ({
    meta: [{ title: "Label Studio — Chemical Dynamics" }, { name: "robots", content: "noindex" }],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      // Arimo shares Helvetica's metrics, which the line breaker measures with
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Arimo:wght@400;700&display=swap",
      },
    ],
  }),
  component: () => (
    <RequireAuth>
      <StudioShell />
    </RequireAuth>
  ),
});

const TABS = [
  { to: "/label-studio/new", label: "Build a label", exact: false, compliance: false },
  { to: "/label-studio", label: "Jobs", exact: true, compliance: false },
  { to: "/label-studio/compliance", label: "Compliance", exact: false, compliance: true },
] as const;

function StudioShell() {
  const access = useStudioAccess();
  if (access.isLoading || !access.data)
    return <p className="py-24 text-center text-sm text-ink-3">Checking staff access…</p>;
  if (!access.data.staff)
    return (
      <div className="mx-auto max-w-xl px-5 py-24">
        <p className="rounded-xl bg-amber-soft px-4 py-3 text-[13px] text-amber">
          {access.data.error ??
            "Label Studio is for Chemical Dynamics marketing and compliance staff."}
        </p>
      </div>
    );
  return (
    <div className="mx-auto max-w-6xl px-5 pb-16 pt-6">
      <p className="text-[11px] font-bold tracking-widest text-cdi uppercase">
        Staff · Label Studio
      </p>
      <nav className="mt-2 flex gap-1.5 border-b border-line pb-3" aria-label="Label Studio">
        {TABS.filter((t) => !t.compliance || access.data.compliance).map((t) => (
          <Link
            key={t.to}
            to={t.to}
            activeOptions={{ exact: t.exact }}
            className="rounded-lg border border-line bg-panel px-3 py-1.5 text-[13px] font-bold"
            activeProps={{ className: "border-cdi bg-cdi text-primary-foreground" }}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      <Outlet />
    </div>
  );
}
