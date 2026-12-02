import { FORMATS, PRINT, type FormatSpec } from "./print-config";
import { fitBlocks, fitFlow, measure, type Para, type TextBlock } from "./text";
import type { LabelContent, Partner } from "./types";

/**
 * The resolved layout: one object, in inches from the top-left of TRIM, that
 * the SVG preview, the PDF exporter and the PPTX exporter all draw from.
 * Templates (templates/*.json) hold geometry and font rules; content builders
 * (keyed by each zone's `content`) turn label data into text blocks and ops.
 */

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Op =
  | {
      kind: "rect";
      x: number;
      y: number;
      w: number;
      h: number;
      fill?: string;
      stroke?: string;
      strokePt?: number;
      radius?: number;
    }
  | {
      kind: "text";
      x: number;
      y: number;
      text: string;
      size: number;
      bold: boolean;
      italic?: boolean;
      color: string;
    }
  | { kind: "image"; x: number; y: number; w: number; h: number; href: string }
  /** inline vector art (barcode, GHS pictograms); `rotate` is degrees clockwise about the box centre */
  | { kind: "svg"; x: number; y: number; w: number; h: number; svg: string; rotate?: number }
  | {
      kind: "line";
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      stroke: string;
      strokePt: number;
    };

export type Edge = "top" | "right" | "bottom" | "left";

export interface ZoneTemplate {
  id: string;
  box: Box;
  /** edges whose fill runs out into the bleed */
  bleed?: Edge[];
  /** a color binding (see FILLS) or a literal hex */
  fill?: string;
  content?: string;
  padding?: { t?: number; r?: number; b?: number; l?: number };
  font?: { size: number; min?: number; leading?: number };
  regulatory?: boolean;
  /** degrees clockwise, for the barcode */
  rotate?: number;
  /** column boxes for a flow zone, in reading order */
  columns?: Box[];
  /** rounded corners on the fill / outline, inches (ignored on edges that bleed) */
  radius?: number;
  /** outline color binding or hex, drawn over the fill */
  stroke?: string;
  strokePt?: number;
}

export interface Template {
  format: FormatSpec["id"];
  /** printed under the zone outlines in the preview, so people know what it's from */
  reference: string;
  zones: ZoneTemplate[];
  /** where the version stamp goes (default: bottom-left inside the safe zone) */
  stamp?: { x: number; y: number; align?: "start" | "end"; color?: string };
}

/** Everything a builder can see. */
export interface LabelInput {
  content: LabelContent;
  partner: Partner;
  /** the partner's product name; replaces {product_name} in the directions */
  productName: string;
  jugSizeGal: number | null;
  logo: { href: string; pxW: number; pxH: number } | null;
  mock: boolean;
  /** marketing copy around the name (label_jobs); not compliance text */
  copy?: LabelCopy;
}

export interface LabelCopy {
  /** "18-3-6"; defaults to N-P-K from the guaranteed analysis */
  analysisLine?: string;
  /** short claims for the chips / line under the name, e.g. "Foliar potassium", "Near 6.5 pH" */
  claims?: string[];
  /** "2.5 gal (9.46 L)"; defaults from the jug size */
  netContents?: string;
}

/** Colors decided once per label (partner colors after contrast checks). */
export interface Palette {
  primary: string;
  accent: string;
  [binding: string]: string;
}

export interface BuildResult {
  ops?: Op[];
  blocks?: TextBlock[];
  /** text poured through several column boxes in order (see layoutFlow) */
  flow?: { boxes: Box[]; paras: Para[]; color: string };
  warnings?: string[];
}

export type Builder = (
  input: LabelInput,
  inner: Box,
  zone: ZoneTemplate,
  palette: Palette,
) => BuildResult;

export interface ResolvedZone {
  id: string;
  box: Box;
  /** fill rectangle, extended into the bleed where the template says so */
  fillBox?: Box | undefined;
  ops: Op[];
  scale: number;
  overflow: boolean;
  /** share of the box the text needs at the final size (over 1 = runs past it) */
  need?: number;
}

export interface ResolvedLabel {
  format: FormatSpec;
  bleed: number;
  safe: number;
  reference: string;
  zones: ResolvedZone[];
  /** version stamp in the corner, e.g. "version 05 12.2026" */
  stamp: Op;
  warnings: string[];
}

function bleedBox(box: Box, edges: Edge[] | undefined, b: number): Box {
  const out = { ...box };
  if (!edges) return out;
  if (edges.includes("left")) {
    out.x -= b;
    out.w += b;
  }
  if (edges.includes("right")) out.w += b;
  if (edges.includes("top")) {
    out.y -= b;
    out.h += b;
  }
  if (edges.includes("bottom")) out.h += b;
  return out;
}

export function innerBox(z: ZoneTemplate): Box {
  const p = { t: 0, r: 0, b: 0, l: 0, ...z.padding };
  return { x: z.box.x + p.l, y: z.box.y + p.t, w: z.box.w - p.l - p.r, h: z.box.h - p.t - p.b };
}

/** Text or art that crosses into the area within `safe` of trim. */
function safeZoneWarnings(zone: ResolvedZone, format: FormatSpec): string[] {
  const s = PRINT.safeIn;
  const out = new Set<string>();
  for (const op of zone.ops) {
    if (op.kind === "rect" || op.kind === "line") continue;
    let x = op.x;
    let y = op.kind === "text" ? op.y - (op.size * 0.72) / 72 : op.y;
    let w = op.kind === "text" ? 0 : op.w;
    let h = op.kind === "text" ? (op.size * 0.72) / 72 : op.h;
    if (op.kind === "svg" && (op.rotate ?? 0) % 180 !== 0) {
      // rotated about its centre: swap the footprint
      x += (w - h) / 2;
      y += (h - w) / 2;
      [w, h] = [h, w];
    }
    if (
      x < s - 1e-6 ||
      y < s - 1e-6 ||
      x + w > format.trimW - s + 1e-6 ||
      y + h > format.trimH - s + 1e-6
    ) {
      out.add(`${zone.id}: content runs into the safe zone (${s} in inside trim).`);
    }
  }
  return [...out];
}

export function resolveLabel(
  template: Template,
  input: LabelInput,
  builders: Record<string, Builder>,
  palette: Palette,
  extraWarnings: string[] = [],
): ResolvedLabel {
  const format = FORMATS[template.format];
  const warnings: string[] = [...extraWarnings];
  const zones: ResolvedZone[] = template.zones.map((z) => {
    const fill = z.fill ? (palette[z.fill] ?? z.fill) : undefined;
    const fillBox = fill ? bleedBox(z.box, z.bleed, PRINT.bleedIn) : undefined;
    const radius = z.bleed?.length ? 0 : (z.radius ?? 0);
    const ops: Op[] =
      fill && fillBox ? [{ kind: "rect", ...fillBox, fill, ...(radius ? { radius } : {}) }] : [];
    if (z.stroke) {
      ops.push({
        kind: "rect",
        ...z.box,
        stroke: palette[z.stroke] ?? z.stroke,
        strokePt: z.strokePt ?? 1,
        ...(radius ? { radius } : {}),
      });
    }
    let scale = 1;
    let overflow = false;
    let need = 0;
    if (z.content) {
      const builder = builders[z.content];
      if (!builder) throw new Error(`No builder for content "${z.content}" (zone ${z.id})`);
      const built = builder(input, innerBox(z), z, palette);
      ops.push(...(built.ops ?? []));
      warnings.push(...(built.warnings ?? []));
      if (built.flow) {
        const minPt = Math.max(z.font?.min ?? 0, z.regulatory ? PRINT.minRegulatoryPt : 0);
        const fit = fitFlow(built.flow.boxes, built.flow.paras, built.flow.color, minPt);
        ops.push(...fit.ops);
        scale = fit.scale;
        overflow = fit.overflow;
        need = fit.need;
        if (overflow)
          warnings.push(
            `Label text runs ${Math.round((fit.need - 1) * 100)}% past the space for it even at ${minPt} pt: shorten the copy or use another design.`,
          );
        else if (scale < 0.999)
          warnings.push(`Label text set at ${Math.round(scale * 100)}% to fit.`);
      }
      if (built.blocks?.length) {
        const minPt = Math.max(z.font?.min ?? 0, z.regulatory ? PRINT.minRegulatoryPt : 0);
        const fit = fitBlocks(built.blocks, minPt);
        ops.push(...fit.ops);
        scale = fit.scale;
        overflow = fit.overflow;
        need = fit.need;
        if (overflow)
          warnings.push(
            `${z.id}: text runs ${Math.round((fit.need - 1) * 100)}% past its space even at ${minPt} pt.`,
          );
        else if (scale < 0.999)
          warnings.push(`${z.id}: text shrunk to ${Math.round(scale * 100)}% to fit.`);
      }
    }
    const zone: ResolvedZone = { id: z.id, box: z.box, fillBox, ops, scale, overflow, need };
    warnings.push(...safeZoneWarnings(zone, format));
    return zone;
  });

  const content = input.content;
  const stampText = `version ${content.version}${content.status === "draft" ? " (DRAFT)" : ""}`;
  const at = template.stamp;
  const stampSize = 4.5;
  const stamp: Op = {
    kind: "text",
    x: at
      ? at.align === "end"
        ? at.x - measure(stampText, stampSize)
        : at.x
      : PRINT.safeIn + 0.02,
    y: at ? at.y : format.trimH - PRINT.safeIn - 0.01,
    text: stampText,
    size: stampSize,
    bold: false,
    color: (at?.color ? palette[at.color] : undefined) ?? palette["stamp"] ?? "#1A1A1A",
  };
  return {
    format,
    bleed: PRINT.bleedIn,
    safe: PRINT.safeIn,
    reference: template.reference,
    zones,
    stamp,
    warnings,
  };
}
