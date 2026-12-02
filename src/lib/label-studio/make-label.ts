import type { Product } from "@/data/products";
import { resolveSquatDesign, type SquatDesign } from "./builders/squat-designs";
import { resolveTallBack } from "./builders/tall-back";
import { npkFromGa, resolveTallFront } from "./builders/tall-front";
import type { FrontCopy, LabelInput, ResolvedLabel } from "./engine";
import type { ImageInfo } from "./palette-from-image";
import { contentForProduct, defaultFront, partnerFromForm } from "./stand-in";
import { upcAValid } from "./types";

/** Everything needed to make one partner's label (tall = front + back). */
export interface LabelSpec {
  product: Product;
  /** name printed on the label; defaults to the CDI product name */
  labelName?: string;
  partner: {
    name: string;
    primary: string;
    accent: string;
    street?: string;
    cityLine?: string;
    phone?: string;
    website?: string;
  };
  logo: ImageInfo | null;
  format: "tall" | "squat";
  /** squat layout (ignored for tall) */
  design?: SquatDesign;
  jugGal: number | null;
  upc?: string;
  mock: boolean;
  front?: Partial<FrontCopy>;
}

export function inputFor(spec: LabelSpec): LabelInput {
  const content = contentForProduct(spec.product);
  const upc = (spec.upc ?? "").replace(/\D/g, "");
  const front = { ...defaultFront(spec.product, content), ...spec.front };
  const input: LabelInput = {
    content,
    partner: partnerFromForm({ ...spec.partner, logoIsLight: spec.logo?.light ?? false }),
    productName: spec.labelName?.trim() || spec.product.name,
    upc: upc && upcAValid(upc) ? upc : null,
    jugSizeGal: spec.jugGal,
    logo: spec.logo ? { href: spec.logo.href, pxW: spec.logo.pxW, pxH: spec.logo.pxH } : null,
    mock: spec.mock,
    front,
  };
  if (!front.analysisLine) input.front = { ...front, analysisLine: npkFromGa(input) ?? "" };
  return input;
}

export function resolveFor(
  format: "tall" | "squat",
  input: LabelInput,
  design: SquatDesign = "bands",
): { title: string; label: ResolvedLabel }[] {
  return format === "tall"
    ? [
        { title: "Front", label: resolveTallFront(input) },
        { title: "Back", label: resolveTallBack(input) },
      ]
    : [{ title: "Wraparound", label: resolveSquatDesign(input, design) }];
}

export const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
