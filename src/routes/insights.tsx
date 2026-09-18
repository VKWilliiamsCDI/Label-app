import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { RequireAuth, useAuth } from "@/lib/auth";
import { getInsights, type Count, type Insights } from "@/lib/insights.functions";

const TITLE = "Insights — Product Match — Chemical Dynamics";

export const Route = createFileRoute("/insights")({
  head: () => ({ meta: [{ title: TITLE }, { name: "robots", content: "noindex" }] }),
  component: () => (
    <RequireAuth>
      <InsightsPage />
    </RequireAuth>
  ),
});

const RANGES: [number, string][] = [
  [7, "Last 7 days"],
  [30, "Last 30 days"],
  [90, "Last 90 days"],
];

function InsightsPage() {
  const { session, staff } = useAuth();
  const [days, setDays] = useState(30);
  const token = session?.access_token ?? "";
  const query = useQuery({
    queryKey: ["insights", days, token],
    enabled: Boolean(token),
    placeholderData: (prev) => prev,
    queryFn: () => getInsights({ data: { accessToken: token, days } }),
  });
  const data: Insights | undefined = query.data;

  return (
    <div className="mx-auto max-w-6xl px-5 pb-16 pt-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold tracking-widest text-cdi uppercase">Staff</p>
          <h1 className="text-3xl font-extrabold tracking-tight">What partners are looking for</h1>
          <p className="mt-1 max-w-[70ch] text-sm text-ink-2">
            Searches, competitor labels matched, products opened and requests made in Product Match.
            Use it to spot gaps in the line, labels that need work, and requests waiting on the
            team.
          </p>
        </div>
        <div className="flex gap-1.5" role="group" aria-label="Date range">
          {RANGES.map(([d, label]) => (
            <button
              key={d}
              onClick={() => setDays(d)}
              className={`rounded-lg border px-3 py-1.5 text-[13px] font-bold ${days === d ? "border-cdi bg-cdi text-primary-foreground" : "border-line bg-panel"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {!staff && !query.isLoading && (
        <p className="mt-6 rounded-xl bg-amber-soft px-4 py-3 text-[13px] text-amber">
          Insights is for Chemical Dynamics staff. Your account isn't on the staff list — ask Ben to
          add it.
        </p>
      )}
      {query.isLoading && <p className="mt-10 text-center text-sm text-ink-3">Loading…</p>}
      {data && !data.ok && staff && (
        <p className="mt-6 rounded-xl bg-amber-soft px-4 py-3 text-[13px] text-amber">
          {data.error}
        </p>
      )}

      {data?.ok && data.totals && (
        <div className={query.isFetching ? "opacity-60 transition-opacity" : "transition-opacity"}>
          {!data.fullAccess && (
            <p className="mt-4 rounded-lg bg-paper px-3 py-2 text-xs text-ink-3">
              Showing only your own activity: set SUPABASE_SERVICE_ROLE_KEY on the server to see
              every partner.
            </p>
          )}
          <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Tile label="Active partners" value={data.totals.reps} />
            <Tile
              label="Labels matched"
              value={data.totals.matches}
              sub={
                data.totals.matches
                  ? `${Math.round((100 * data.totals.weakMatches) / data.totals.matches)}% found no close match`
                  : undefined
              }
            />
            <Tile
              label="Catalog searches"
              value={data.totals.searches}
              sub={`${data.totals.labelOpens} labels opened`}
            />
            <Tile
              label="Requests"
              value={data.totals.requests}
              sub={`${data.totals.openRequests} still open`}
            />
          </div>

          <Activity daily={data.daily ?? []} days={days} />

          <div className="mt-6 grid gap-4 lg:grid-cols-2">
            <Table
              title="Competitor labels brought in"
              hint="What reps are up against. 'new label' means the library didn't recognise it."
              rows={data.topCompetitors ?? []}
            />
            <Table
              title="Product gaps"
              hint="Labels where nothing in the line came close — candidates for a new product."
              rows={data.gaps ?? []}
              empty="No weak matches in this period."
            />
            <Table
              title="Our products surfaced first"
              hint="The #1 match shown to reps."
              rows={data.topProducts ?? []}
            />
            <Table
              title="Labels opened"
              hint="Product label images reps opened in the catalog."
              rows={data.topOpened ?? []}
            />
            <Table
              title="Top searches"
              hint="What reps type into the catalog search."
              rows={data.topSearches ?? []}
            />
            <Table title="Most active partners" rows={data.reps ?? []} />
          </div>

          <section className="mt-6">
            <h2 className="text-lg font-extrabold tracking-tight">Requests</h2>
            <p className="mb-2 text-xs text-ink-3">
              {(data.requestsByKind ?? []).map((k) => `${k.count} ${k.label}`).join(" · ") ||
                "No requests in this period."}
            </p>
            {data.requests && data.requests.length > 0 && (
              <div className="overflow-x-auto rounded-xl border border-line bg-panel">
                <table className="w-full border-collapse text-[13px]">
                  <thead>
                    <tr className="bg-paper text-left text-[11.5px] text-ink-2">
                      {["When", "Type", "Partner", "Product / subject", "Routed to", "Status"].map(
                        (h) => (
                          <th key={h} className="border-b border-line px-2 py-1.5 font-semibold">
                            {h}
                          </th>
                        ),
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {data.requests.map((r) => (
                      <tr key={r.id}>
                        <td className="border-b border-line px-2 py-1.5 whitespace-nowrap tabular-nums">
                          {r.created_at.slice(0, 10)}
                        </td>
                        <td className="border-b border-line px-2 py-1.5">{r.kind}</td>
                        <td className="border-b border-line px-2 py-1.5">
                          {r.requester_email ?? "—"}
                        </td>
                        <td className="border-b border-line px-2 py-1.5">
                          {r.product_name ?? r.subject}
                        </td>
                        <td className="border-b border-line px-2 py-1.5">
                          {r.routed_to}
                          {r.emailed ? "" : " (not emailed)"}
                        </td>
                        <td className="border-b border-line px-2 py-1.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${r.status === "new" ? "bg-amber-soft text-amber" : "bg-cdi-soft text-cdi"}`}
                          >
                            {r.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <p className="mt-8 text-xs text-ink-3">
            Back to{" "}
            <Link to="/" className="underline">
              Product Match
            </Link>
            .
          </p>
        </div>
      )}
    </div>
  );
}

function Tile({ label, value, sub }: { label: string; value: number; sub?: string | undefined }) {
  return (
    <div className="panel px-4 py-3">
      <p className="text-xs font-semibold text-ink-2">{label}</p>
      <p className="mt-1 text-3xl font-semibold">{value.toLocaleString()}</p>
      {sub && <p className="mt-0.5 text-xs text-ink-3">{sub}</p>}
    </div>
  );
}

/** Single-series column chart of events per day, with a hover readout and a table view. */
function Activity({
  daily,
  days,
}: {
  daily: { day: string; events: number; matches: number; searches: number }[];
  days: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const max = Math.max(1, ...daily.map((d) => d.events));
  const W = 960,
    H = 160,
    padL = 36,
    padB = 22,
    padT = 8;
  const innerW = W - padL - 8,
    innerH = H - padB - padT;
  const band = innerW / Math.max(1, daily.length);
  const barW = Math.min(24, band * 0.7);
  const ticks = [0, Math.ceil(max / 2), max];
  const fmtDay = (d: string) =>
    new Date(d + "T00:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const active = hover != null ? daily[hover] : null;
  return (
    <section className="panel mt-6 px-4 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-base font-extrabold tracking-tight">Activity per day</h2>
          <p className="text-xs text-ink-3">Every tracked action, last {days} days</p>
        </div>
        <div className="flex items-center gap-3 text-xs">
          {active && (
            <span className="text-ink-2">
              <b className="text-ink">{active.events}</b> on {fmtDay(active.day)} · {active.matches}{" "}
              matches · {active.searches} searches
            </span>
          )}
          <button
            type="button"
            onClick={() => setTable((t) => !t)}
            className="rounded-md border border-line px-2 py-0.5 font-semibold"
          >
            {table ? "Chart" : "Table"}
          </button>
        </div>
      </div>
      {table ? (
        <table className="mt-2 w-full text-[12.5px] tabular-nums">
          <thead>
            <tr className="text-left text-[11px] text-ink-2">
              <th className="py-1">Day</th>
              <th>Events</th>
              <th>Matches</th>
              <th>Searches</th>
            </tr>
          </thead>
          <tbody>
            {daily.map((d) => (
              <tr key={d.day}>
                <td className="py-0.5">{d.day}</td>
                <td>{d.events}</td>
                <td>{d.matches}</td>
                <td>{d.searches}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="mt-2 w-full"
          role="img"
          aria-label="Events per day"
          onMouseLeave={() => setHover(null)}
        >
          {ticks.map((t) => {
            const y = padT + innerH - (t / max) * innerH;
            return (
              <g key={t}>
                <line x1={padL} x2={W - 8} y1={y} y2={y} stroke="var(--line)" strokeWidth="1" />
                <text x={padL - 6} y={y + 4} textAnchor="end" fontSize="11" fill="var(--ink-3)">
                  {t.toLocaleString()}
                </text>
              </g>
            );
          })}
          {daily.map((d, i) => {
            const h = (d.events / max) * innerH;
            const x = padL + i * band + (band - barW) / 2;
            const y = padT + innerH - h;
            const r = Math.min(4, h / 2);
            const path =
              h <= 0
                ? ""
                : `M${x},${y + innerH - (innerH - h)} v${-(h - r)} a${r},${r} 0 0 1 ${r},${-r} h${barW - 2 * r} a${r},${r} 0 0 1 ${r},${r} v${h - r} z`;
            const showLabel =
              days <= 7 || i === daily.length - 1 || i % Math.ceil(daily.length / 6) === 0;
            return (
              <g key={d.day}>
                {path && (
                  <path
                    d={path}
                    fill="var(--cdi)"
                    opacity={hover === null || hover === i ? 1 : 0.55}
                  />
                )}
                <rect
                  x={padL + i * band}
                  y={padT}
                  width={band}
                  height={innerH}
                  fill="transparent"
                  onMouseEnter={() => setHover(i)}
                  onFocus={() => setHover(i)}
                  tabIndex={0}
                  aria-label={`${fmtDay(d.day)}: ${d.events} events`}
                />
                {showLabel && (
                  <text
                    x={x + barW / 2}
                    y={H - 6}
                    textAnchor="middle"
                    fontSize="11"
                    fill="var(--ink-3)"
                  >
                    {fmtDay(d.day)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
    </section>
  );
}

function Table({
  title,
  hint,
  rows,
  empty,
}: {
  title: string;
  hint?: string;
  rows: Count[];
  empty?: string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <section className="panel px-4 py-3">
      <h2 className="text-base font-extrabold tracking-tight">{title}</h2>
      {hint && <p className="mb-2 text-xs text-ink-3">{hint}</p>}
      {rows.length === 0 ? (
        <p className="text-[13px] text-ink-3">{empty ?? "Nothing yet."}</p>
      ) : (
        <ul className="divide-y divide-line text-[13px]">
          {rows.map((r) => (
            <li key={r.key} className="grid grid-cols-[1fr_auto] items-center gap-3 py-1.5">
              <div className="min-w-0">
                <div className="truncate font-semibold">{r.label}</div>
                {r.extra && <div className="truncate text-[11.5px] text-ink-3">{r.extra}</div>}
                <div className="mt-1 h-1.5 overflow-hidden rounded bg-line">
                  <div
                    className="h-full rounded bg-cdi"
                    style={{ width: `${(100 * r.count) / max}%` }}
                  />
                </div>
              </div>
              <b className="tabular-nums">{r.count.toLocaleString()}</b>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
