import { ExternalLink, FileImage } from "lucide-react";
import { productLabel } from "@/data/productLabels";
import { track } from "@/lib/track";

interface ProductLabelProps {
  productId: string;
  productName: string;
  compact?: boolean;
}

export function ProductLabel({ productId, productName, compact = false }: ProductLabelProps) {
  const label = productLabel(productId);

  if (label && !label.image && label.pdf) {
    return (
      <a
        href={label.pdf}
        target="_blank"
        rel="noreferrer"
        className={`flex items-center justify-center gap-2 border-line bg-paper px-4 text-[13px] font-semibold text-ink ${compact ? "h-12 border-y" : "min-h-36 border-b"}`}
      >
        <FileImage className="size-4" aria-hidden="true" /> View label (PDF){" "}
        <ExternalLink className="size-3" aria-hidden="true" />
      </a>
    );
  }

  if (!label || !label.image) {
    return compact ? null : (
      <div className="flex min-h-36 items-center justify-center border-b border-line bg-paper px-4 text-center text-xs text-ink-3">
        Official label image not currently available
      </div>
    );
  }

  return (
    <a
      href={label.image}
      target="_blank"
      rel="noreferrer"
      className={`group relative block overflow-hidden border-line bg-paper ${compact ? "border-y" : "border-b"}`}
      aria-label={`Open the full ${productName} product label`}
      onClick={() => track("label_open", { product_id: productId })}
    >
      <img
        src={label.image}
        alt={`${productName} official product label`}
        loading="lazy"
        className={`w-full object-contain transition-transform duration-200 group-hover:scale-[1.015] ${compact ? "h-28" : "h-44"}`}
      />
      <span className="absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-md border border-line bg-panel/95 px-2 py-1 text-[11px] font-semibold text-ink shadow-card">
        <FileImage className="size-3.5" aria-hidden="true" /> View label
        <ExternalLink className="size-3" aria-hidden="true" />
      </span>
    </a>
  );
}
