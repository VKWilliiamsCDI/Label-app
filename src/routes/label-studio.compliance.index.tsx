import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { PRODUCTS } from "@/data/products";
import { useAuth } from "@/lib/auth";
import { listContentStatus } from "@/lib/label-studio/content.functions";
import { useStudioAccess } from "@/lib/label-studio/use-studio-access";

export const Route = createFileRoute("/label-studio/compliance/")({ component: ComplianceList });

type Filter = "all" | "approved" | "review" | "none";

/** Every catalog product with where its label text stands. */
function ComplianceList() {
  const access = useStudioAccess();
  const { session } = useAuth();
  const token = session?.access_token ?? "";
  const q = useQuery({
    queryKey: ["label-content-status", token],
    enabled: Boolean(token) && !!access.data?.compliance,
    queryFn: () => listContentStatus({ data: { accessToken: token } }),
  });
  const [find, setFind] = useState("");
  const [filter, setFilter] = useState<Filter>("all");

  const rows = useMemo(() => {
    const d = q.data?.ok ? q.data : null;
    const saved = new Map((d?.rows ?? []).map((r) => [r.product_id, r]));
    const latest = new Map<string, NonNullable<typeof d>["versions"][number]>();
    for (const v of d?.versions ?? []) if (!latest.has(v.product_id)) latest.set(v.product_id, v);
    return PRODUCTS.map((p) => {
      const row = saved.get(p.id);
      const approved = latest.get(p.id);
      // "review": a saved draft waiting for approval (new text, or edits after an approval)
      const state: Exclude<Filter, "all"> =
        row?.status === "draft" ? "review" : approved ? "approved" : "none";
      return { p, row, approved, state };
    }).sort(
      (a, b) =>
        a.p.brand.localeCompare(b.p.brand) ||
        a.p.name.localeCompare(b.p.name, undefined, { numeric: true }),
    );
  }, [q.data]);

  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = rows.filter(
    (r) =>
      (filter === "all" || r.state === filter) &&
      words.every((w) =>
        `${r.p.brand} ${r.p.name} ${r.p.grade} ${r.p.id}`.toLowerCase().includes(w),
      ),
  );
  const count = (f: Filter) =>
    f === "all" ? rows.length : rows.filter((r) => r.state === f).length;

  if (access.data && !access.data.compliance)
    return (
      <p className="mt-6 rounded-xl bg-amber-soft px-4 py-3 text-[13px] text-amber">
        Only compliance staff can review and approve label text.
      </p>
    );

  return (
    <div className="mt-6">
      <h1 className="text-3xl font-extrabold tracking-tight">Compliance review</h1>
      <p className="mt-1 max-w-[70ch] text-sm text-ink-2">
        Each product's label text (guaranteed analysis, directions, hazards and precautions) starts
        as a draft. Open a product, check its text against the source, and approve it as a version.
        Labels built from approved text print without the DRAFT PROOF stamp.
      </p>
      {q.isLoading && <p className="mt-10 text-center text-sm text-ink-3">Loading…</p>}
      {q.data && !q.data.ok && (
        <p className="mt-6 rounded-xl bg-amber-soft px-4 py-3 text-[13px] text-amber">
          {q.data.error}
        </p>
      )}
      {q.data?.ok && (
        <>
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={find}
              onChange={(e) => setFind(e.target.value)}
              placeholder="Search products"
              aria-label="Search products"
              className="rounded-lg border border-line bg-panel px-3 py-1.5 text-[13px]"
            />
            {(
              [
                ["all", "All"],
                ["review", "Waiting for approval"],
                ["approved", "Approved"],
                ["none", "Not started"],
              ] as [Filter, string][]
            ).map(([f, name]) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                aria-pressed={filter === f}
                className={`rounded-lg border px-3 py-1.5 text-[13px] font-bold ${
                  filter === f
                    ? "border-cdi bg-cdi text-primary-foreground"
                    : "border-line bg-panel"
                }`}
              >
                {name} ({count(f)})
              </button>
            ))}
          </div>
          <table className="mt-4 w-full text-left text-[13px]">
            <thead className="text-[11px] tracking-widest text-ink-3 uppercase">
              <tr>
                <th className="py-2">Product</th>
                <th>Status</th>
                <th>Approved version</th>
                <th>Last change</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(({ p, row, approved, state }) => (
                <tr key={p.id} className="border-t border-line">
                  <td className="py-2">
                    <Link
                      to="/label-studio/compliance/$productId"
                      params={{ productId: p.id }}
                      className="font-semibold text-cdi underline"
                    >
                      {p.name.startsWith(p.brand) ? p.name : `${p.brand} ${p.name}`}
                    </Link>
                    <span className="text-ink-3"> · {p.grade}</span>
                  </td>
                  <td>
                    {state === "approved"
                      ? "Approved"
                      : state === "review"
                        ? approved
                          ? "Edited, waiting for approval"
                          : "Draft, waiting for approval"
                        : "Not started"}
                  </td>
                  <td>
                    {approved
                      ? `${approved.version} · ${approved.approved_by} · ${new Date(approved.approved_at).toLocaleDateString()}`
                      : "—"}
                  </td>
                  <td>
                    {row
                      ? `${row.updated_by ?? "seed"} · ${new Date(row.updated_at).toLocaleDateString()}`
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!shown.length && <p className="mt-6 text-sm text-ink-3">No products match.</p>}
        </>
      )}
    </div>
  );
}
