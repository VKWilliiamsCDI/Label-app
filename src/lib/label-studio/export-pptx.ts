import type PptxGenJS from "pptxgenjs";
import type { Op, ResolvedLabel } from "./engine";
import { parseSvg } from "./export-pdf";
import { PRINT } from "./print-config";
import { measure } from "./text";

/**
 * PowerPoint from ResolvedLabels — the same object the preview and the PDF draw.
 * One slide per label, at trim + bleed, built from native, editable shapes:
 * filled boxes are rectangles, every line of text is its own text box at the
 * position the line breaker chose, rules are lines. GHS pictograms and the
 * barcode go in as SVG pictures (PowerPoint draws them as vectors, and
 * "Convert to Shape" makes them editable); logos are placed as pictures.
 *
 * Text is set in Arial, which has Helvetica's widths, so lines end where the
 * preview and the PDF end them. A PowerPoint file is for review and small
 * edits; the PDF stays the print file.
 */

/** Arial's ascent (hhea / winAscent 1854 of 2048 units): top of a text box to its first baseline */
const ASCENT = 0.905;
/** height of a one-line text box, in em */
const LINE_EM = 1.2;
const FONT = "Arial";

const color = (h: string | undefined) => {
  let m = (h ?? "#000000").replace("#", "");
  if (m.length === 3) m = m.replace(/(.)/g, "$1$1");
  return /^[0-9a-f]{6}$/i.test(m) ? m.toUpperCase() : "000000";
};

const toBase64 = (s: string) => {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};

/**
 * An SVG as a base64 data URL, with a pixel width/height on the root so the PNG
 * fallback PowerPoint keeps beside it is sharp (about 300 dpi at its placed size).
 */
export function svgDataUrl(svg: string, wIn: number, hIn: number): string {
  let out = svg.trim();
  if (!/<svg[^>]*\sxmlns=/.test(out))
    out = out.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
  const px = (inches: number) => String(Math.max(16, Math.round(inches * 300)));
  out = out.replace(/<svg\b([^>]*)>/, (_m, a: string) => {
    const kept = a.replace(/\s(width|height)="[^"]*"/g, "");
    return `<svg width="${px(wIn)}" height="${px(hIn)}"${kept}>`;
  });
  return `data:image/svg+xml;base64,${toBase64(out)}`;
}

/** PowerPoint takes PNG, JPEG, GIF and SVG; anything else is redrawn as PNG in the browser. */
async function pictureData(href: string): Promise<string | null> {
  if (/^data:image\/(png|jpe?g|gif);base64,/i.test(href)) return href;
  if (/^data:image\/svg\+xml/i.test(href)) {
    const comma = href.indexOf(",");
    const head = href.slice(0, comma);
    const body = href.slice(comma + 1);
    if (/;base64$/i.test(head)) return `data:image/svg+xml;base64,${body}`;
    return `data:image/svg+xml;base64,${toBase64(decodeURIComponent(body))}`;
  }
  if (typeof document === "undefined") return null;
  const el = new Image();
  el.src = href;
  await el.decode();
  const canvas = document.createElement("canvas");
  canvas.width = el.naturalWidth || 1200;
  canvas.height = el.naturalHeight || 1200;
  canvas.getContext("2d")?.drawImage(el, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/png");
}

interface Ctx {
  pptx: PptxGenJS;
  slide: PptxGenJS.Slide;
  /** inches from the slide's top-left to the label's trim top-left */
  ox: number;
  oy: number;
  pictures: Map<string, string | null>;
}

async function drawOp(c: Ctx, op: Op) {
  const { slide, pptx } = c;
  switch (op.kind) {
    case "rect": {
      const radius = Math.min(op.radius ?? 0, op.w / 2, op.h / 2);
      slide.addShape(radius > 0 ? pptx.ShapeType.roundRect : pptx.ShapeType.rect, {
        x: c.ox + op.x,
        y: c.oy + op.y,
        w: op.w,
        h: op.h,
        ...(radius > 0 ? { rectRadius: radius } : {}),
        fill: op.fill ? { color: color(op.fill) } : { type: "none" },
        line: op.stroke ? { color: color(op.stroke), width: op.strokePt ?? 0.5 } : { type: "none" },
      });
      return;
    }
    case "text": {
      const em = op.size / 72;
      // a little slack so PowerPoint never wraps a line the breaker kept whole
      const w = measure(op.text, op.size, op.bold) * 1.04 + em * 0.5;
      slide.addText(op.text, {
        x: c.ox + op.x,
        y: c.oy + op.y - ASCENT * em,
        w,
        h: LINE_EM * em,
        margin: 0,
        fontFace: FONT,
        fontSize: op.size,
        bold: op.bold,
        italic: !!op.italic,
        color: color(op.color),
        align: "left",
        valign: "top",
        wrap: false,
        fit: "none",
        lineSpacingMultiple: 1,
        paraSpaceBefore: 0,
        paraSpaceAfter: 0,
      });
      return;
    }
    case "line":
      slide.addShape(pptx.ShapeType.line, {
        x: c.ox + Math.min(op.x1, op.x2),
        y: c.oy + Math.min(op.y1, op.y2),
        w: Math.abs(op.x2 - op.x1),
        h: Math.abs(op.y2 - op.y1),
        // a line from top-right to bottom-left is a flipped box diagonal
        flipH: (op.x2 - op.x1) * (op.y2 - op.y1) < 0,
        line: { color: color(op.stroke), width: op.strokePt },
      });
      return;
    case "svg": {
      // fit the viewBox inside the box (xMidYMid meet), as the preview does
      const { vbW, vbH } = parseSvg(op.svg);
      const k = Math.min(op.w / vbW, op.h / vbH);
      const [w, h] = [vbW * k, vbH * k];
      slide.addImage({
        data: svgDataUrl(op.svg, w, h),
        x: c.ox + op.x + (op.w - w) / 2,
        y: c.oy + op.y + (op.h - h) / 2,
        w,
        h,
        ...(op.rotate ? { rotate: op.rotate } : {}),
      });
      return;
    }
    case "image": {
      if (!c.pictures.has(op.href)) c.pictures.set(op.href, await pictureData(op.href));
      const data = c.pictures.get(op.href);
      if (data) slide.addImage({ data, x: c.ox + op.x, y: c.oy + op.y, w: op.w, h: op.h });
      return;
    }
  }
}

export interface PptxOptions {
  /** draw the trim line as a 0.25 pt magenta outline */
  cutPath: boolean;
  /** diagonal DRAFT PROOF watermark (draft label_content outside Sample mode) */
  draftWatermark: boolean | boolean[];
  title: string;
  /** speaker notes per label (partner, product, checks…) */
  notes?: (string | undefined)[];
}

/**
 * A slide is the label's trim + bleed. A deck has one slide size, so when labels
 * of different shapes share a file the slide fits the largest and each label is
 * centred on it.
 */
export async function labelsToPptx(
  labels: ResolvedLabel[],
  opts: PptxOptions,
): Promise<Uint8Array> {
  const { default: PptxGenJS } = await import("pptxgenjs");
  const pptx = new PptxGenJS();
  const size = (l: ResolvedLabel) => ({
    w: l.format.trimW + 2 * l.bleed,
    h: l.format.trimH + 2 * l.bleed,
  });
  const slideW = Math.max(1, ...labels.map((l) => size(l).w));
  const slideH = Math.max(1, ...labels.map((l) => size(l).h));
  pptx.defineLayout({ name: "LABEL", width: slideW, height: slideH });
  pptx.layout = "LABEL";
  pptx.title = opts.title;
  pptx.company = "Chemical Dynamics";
  pptx.author = "CDI Label Studio";
  pptx.theme = { headFontFace: FONT, bodyFontFace: FONT };

  const pictures = new Map<string, string | null>();
  for (const [i, label] of labels.entries()) {
    const slide = pptx.addSlide();
    const { w, h } = size(label);
    const c: Ctx = {
      pptx,
      slide,
      ox: (slideW - w) / 2 + label.bleed,
      oy: (slideH - h) / 2 + label.bleed,
      pictures,
    };
    for (const z of label.zones) for (const op of z.ops) await drawOp(c, op);
    await drawOp(c, label.stamp);

    const draft = Array.isArray(opts.draftWatermark)
      ? (opts.draftWatermark[i] ?? false)
      : opts.draftWatermark;
    if (draft) {
      const text = "DRAFT PROOF - NOT FOR PRINT";
      const ang = Math.atan2(h, w);
      const len = 0.75 * Math.hypot(w, h);
      const pt = len / measure(text, 1, true);
      const boxH = (pt / 72) * LINE_EM;
      slide.addText(text, {
        x: c.ox - label.bleed + w / 2 - len / 2,
        y: c.oy - label.bleed + h / 2 - boxH / 2,
        w: len,
        h: boxH,
        margin: 0,
        fontFace: FONT,
        fontSize: Math.round(pt * 10) / 10,
        bold: true,
        color: "E31A1A",
        transparency: 72,
        align: "center",
        valign: "middle",
        wrap: false,
        fit: "none",
        rotate: 360 - (ang * 180) / Math.PI,
      });
    }
    if (opts.cutPath) {
      const r = label.format.cornerRadius;
      slide.addShape(r > 0 ? pptx.ShapeType.roundRect : pptx.ShapeType.rect, {
        x: c.ox,
        y: c.oy,
        w: label.format.trimW,
        h: label.format.trimH,
        ...(r > 0 ? { rectRadius: r } : {}),
        fill: { type: "none" },
        line: { color: color(PRINT.cutPath.color), width: PRINT.cutPath.strokePt },
      });
    }
    const note = opts.notes?.[i];
    if (note) slide.addNotes(note);
  }
  const out = await pptx.write({ outputType: "uint8array" });
  return out as Uint8Array;
}
