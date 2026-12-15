import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { byId } from "@/data/products";
import { ComplianceEditor } from "@/components/label-studio/ComplianceEditor";
import { useAuth } from "@/lib/auth";
import { getContent } from "@/lib/label-studio/content.functions";
import { useStudioAccess } from "@/lib/label-studio/use-studio-access";

export const Route = createFileRoute("/label-studio/compliance/$productId")({
  component: EditContent,
});

/** Review, edit and approve one product's label text. */
function EditContent() {
  const { productId } = Route.useParams();
  const product = byId(productId);
  const access = useStudioAccess();
  const { session } = useAuth();
  const token = session?.access_token ?? "";
  const q = useQuery({
    queryKey: ["label-content", token, productId],
    enabled: Boolean(token) && !!product && !!access.data?.compliance,
    queryFn: () => getContent({ data: { accessToken: token, productId } }),
  });

  const back = (
    <Link to="/label-studio/compliance" className="text-[13px] font-semibold text-cdi underline">
      ← All products
    </Link>
  );
  if (!product)
    return (
      <div className="mt-6">
        {back}
        <p className="mt-4 text-sm">There's no product {productId} in the catalog.</p>
      </div>
    );
  if (access.data && !access.data.compliance)
    return (
      <p className="mt-6 rounded-xl bg-amber-soft px-4 py-3 text-[13px] text-amber">
        Only compliance staff can review and approve label text.
      </p>
    );
  return (
    <div className="mt-6">
      {back}
      <h1 className="mt-2 mb-4 text-3xl font-extrabold tracking-tight">
        {product.name.startsWith(product.brand) ? product.name : `${product.brand} ${product.name}`}{" "}
        <span className="text-ink-3 text-xl font-bold">{product.grade}</span>
      </h1>
      {q.isLoading && <p className="mt-10 text-center text-sm text-ink-3">Loading…</p>}
      {q.data && !q.data.ok && (
        <p className="rounded-xl bg-amber-soft px-4 py-3 text-[13px] text-amber">{q.data.error}</p>
      )}
      {q.data?.ok && (
        <ComplianceEditor
          key={productId}
          product={product}
          saved={q.data.row}
          versions={q.data.versions}
          token={token}
        />
      )}
    </div>
  );
}
