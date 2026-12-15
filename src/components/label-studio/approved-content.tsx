import { useMemo, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth";
import { listApprovedContent } from "@/lib/label-studio/content.functions";
import { ApprovedContext, type Approved } from "./approved-context";

/** Loads the approved label text for the builders (see approved-context.ts). */
export function ApprovedContentProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const token = session?.access_token ?? "";
  const q = useQuery({
    queryKey: ["label-content-approved", token],
    enabled: Boolean(token),
    staleTime: 60_000,
    queryFn: () => listApprovedContent({ data: { accessToken: token } }),
  });
  const value = useMemo<Approved>(() => {
    const d = q.data;
    return {
      byProduct: new Map(d?.ok ? d.rows.map((r) => [r.product_id, r]) : []),
      loading: q.isLoading,
      error: d && !d.ok ? d.error : q.error ? String(q.error) : null,
    };
  }, [q.data, q.isLoading, q.error]);
  return <ApprovedContext.Provider value={value}>{children}</ApprovedContext.Provider>;
}
