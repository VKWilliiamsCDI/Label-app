import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth";
import { listLabelJobs } from "@/lib/label-studio/studio.functions";

export const Route = createFileRoute("/label-studio/")({ component: JobList });

function JobList() {
  const { session } = useAuth();
  const token = session?.access_token ?? "";
  const jobs = useQuery({
    queryKey: ["label-jobs", token],
    enabled: Boolean(token),
    queryFn: () => listLabelJobs({ data: { accessToken: token } }),
  });
  const data = jobs.data;
  return (
    <div className="mt-6">
      <h1 className="text-3xl font-extrabold tracking-tight">Label jobs</h1>
      <p className="mt-1 max-w-[70ch] text-sm text-ink-2">
        White-label jug labels: a CDI product, a partner brand and a format, exported as a print PDF
        and an editable PPTX. The builder comes in a later step; the tall front and back templates
        can be checked under{" "}
        <Link to="/label-studio/fixtures" className="font-semibold text-cdi underline">
          Fixtures
        </Link>
        .
      </p>
      {jobs.isLoading && <p className="mt-10 text-center text-sm text-ink-3">Loading…</p>}
      {data && !data.ok && (
        <p className="mt-6 rounded-xl bg-amber-soft px-4 py-3 text-[13px] text-amber">
          {data.error}
        </p>
      )}
      {data?.ok && !data.jobs?.length && (
        <p className="mt-6 text-sm text-ink-3">No saved jobs yet.</p>
      )}
      {data?.ok && !!data.jobs?.length && (
        <table className="mt-6 w-full text-left text-[13px]">
          <thead className="text-[11px] tracking-widest text-ink-3 uppercase">
            <tr>
              <th className="py-2">Partner product</th>
              <th>Format</th>
              <th>Content version</th>
              <th>Mock</th>
              <th>Created</th>
            </tr>
          </thead>
          <tbody>
            {data.jobs.map((j) => (
              <tr key={j.id} className="border-t border-line">
                <td className="py-2 font-semibold">{j.partner_product_name}</td>
                <td>{j.format === "tall" ? "Tall (front + back)" : "Squat"}</td>
                <td>{j.content_version ?? "—"}</td>
                <td>{j.mock_mode ? "Yes" : "No"}</td>
                <td>{new Date(j.created_at).toLocaleDateString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
