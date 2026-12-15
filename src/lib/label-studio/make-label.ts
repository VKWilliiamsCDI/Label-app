import type { Product } from "@/data/products";
import { resolveDesign, type Design, type Shape } from "./builders/designs";
import type { LabelCopy, LabelInput, ResolvedLabel } from "./engine";
import type { ImageInfo } from "./palette-from-image";
import { contentForProduct, defaultCopy, partnerFromForm } from "./stand-in";
import type { LabelContent } from "./types";

/** Everything needed to make one partner's label. */
export interface LabelSpec {
  product: Product;
  /** name printed on the label; defaults to the CDI product name */
  labelName?: string;
  partner: { name: string; primary: string; accent: string };
  logo: ImageInfo | null;
  format: Shape;
  design: Design;
  jugGal: number | null;
  mock: boolean;
  copy?: LabelCopy;
  /** label content to use instead of the catalog's (a specimen tag read by tag.ts) */
  content?: LabelContent;
}

/** "18-3-6" from the Total N / P2O5 / K2O rows. */
export function npkFromGa(content: LabelContent): string | null {
  const rows = content.guaranteed_analysis.rows;
  const find = (sym: string) => rows.find((r) => r.symbol === sym)?.percent ?? 0;
  const [n, p, k] = [find("N"), find("P2O5"), find("K2O")];
  const f = (v: number) => String(Math.round(v * 100) / 100);
  return n || p || k ? `${f(n)}-${f(p)}-${f(k)}` : null;
}

export function inputFor(spec: LabelSpec): LabelInput {
  const content = spec.content ?? contentForProduct(spec.product);
  const copy: LabelCopy = { ...defaultCopy(spec.product, content), ...spec.copy };
  if (!copy.analysisLine) copy.analysisLine = npkFromGa(content) ?? "";
  return {
    content,
    partner: partnerFromForm({ ...spec.partner, logoIsLight: spec.logo?.light ?? false }),
    productName: spec.labelName?.trim() || spec.product.name,
    jugSizeGal: spec.jugGal,
    logo: spec.logo ? { href: spec.logo.href, pxW: spec.logo.pxW, pxH: spec.logo.pxH } : null,
    mock: spec.mock,
    copy,
  };
}

export function resolveSpec(spec: LabelSpec): ResolvedLabel {
  return resolveDesign(inputFor(spec), spec.format, spec.design);
}

export const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** file name for a label's PDF */
export function pdfName(spec: LabelSpec, draft: boolean) {
  const name = spec.labelName?.trim() || spec.product.name;
  return `${slug(spec.partner.name || "partner")}-${slug(name)}-${spec.format}-${spec.design}${draft ? "-draft" : ""}.pdf`;
}

export const PPTX_MIME =
  "application/vnd.openxmlformats-officedocument.presentationml.presentation";

/** file name for a label's PowerPoint (same as the PDF's, .pptx) */
export function pptxName(spec: LabelSpec, draft: boolean) {
  return pdfName(spec, draft).replace(/\.pdf$/, ".pptx");
}
