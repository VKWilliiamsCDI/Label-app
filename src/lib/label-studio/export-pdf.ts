import fontkit from "@pdf-lib/fontkit";
import {
  PDFDocument,
  concatTransformationMatrix,
  degrees,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from "pdf-lib";
import type { Op, ResolvedLabel } from "./engine";
import { PRINT } from "./print-config";
import arimoRegularUrl from "@/assets/fonts/Arimo-Regular.ttf";
import arimoBoldUrl from "@/assets/fonts/Arimo-Bold.ttf";
import arimoItalicUrl from "@/assets/fonts/Arimo-Italic.ttf";
import arimoBoldItalicUrl from "@/assets/fonts/Arimo-BoldItalic.ttf";

/**
 * PDF proof from ResolvedLabels — the same object the preview draws, one page
 * per label, at trim + bleed. Vector throughout (barcode, pictograms, icons);
 * logos are placed at their native resolution.
 *
 * Fonts: Arimo Regular / Bold / Italic / Bold Italic, embedded and subset to the
 * glyphs used, so the proof prints the same on any RIP. Arimo shares Helvetica's
 * widths, which is what the line breaker measured with, so text sits where the
 * preview shows it. Colors are RGB: the printer converts to CMYK.
 */

/** Raw TrueType bytes for the four label faces. */
export interface LabelFontBytes {
  regular: ArrayBuffer | Uint8Array;
  bold: ArrayBuffer | Uint8Array;
  italic: ArrayBuffer | Uint8Array;
  boldItalic: ArrayBuffer | Uint8Array;
}

let fontBytes: Promise<LabelFontBytes> | null = null;

/** Fetches the bundled Arimo files once per page load. */
export function loadLabelFonts(): Promise<LabelFontBytes> {
  const get = async (url: string) => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`Could not load label font ${url} (${r.status})`);
    return r.arrayBuffer();
  };
  fontBytes ??= Promise.all([
    get(arimoRegularUrl),
    get(arimoBoldUrl),
    get(arimoItalicUrl),
    get(arimoBoldItalicUrl),
  ]).then(([regular, bold, italic, boldItalic]) => ({ regular, bold, italic, boldItalic }));
  fontBytes.catch(() => (fontBytes = null)); // let a later export retry
  return fontBytes;
}

const hex = (h: string) => {
  let m = h.replace("#", "");
  if (m.length === 3) m = m.replace(/(.)/g, "$1$1");
  if (!/^[0-9a-f]{6}$/i.test(m)) m = "000000";
  return rgb(
    parseInt(m.slice(0, 2), 16) / 255,
    parseInt(m.slice(2, 4), 16) / 255,
    parseInt(m.slice(4, 6), 16) / 255,
  );
};

/** Arimo has ≤ ≥ and thin spaces; only drop characters it has no glyph for. */
const charSets = new WeakMap<PDFFont, Set<number>>();
const encodable = (font: PDFFont, s: string) => {
  let ok = charSets.get(font);
  if (!ok) charSets.set(font, (ok = new Set(font.getCharacterSet())));
  return [...s].map((ch) => (ok.has(ch.codePointAt(0)!) ? ch : "?")).join("");
};

interface Ctx {
  page: PDFPage;
  pageH: number;
  b: number;
  regular: PDFFont;
  bold: PDFFont;
  italic: PDFFont;
  boldItalic: PDFFont;
  images: Map<string, PDFImage>;
}

const X = (c: Ctx, inches: number) => (inches + c.b) * 72;
const Y = (c: Ctx, inches: number) => c.pageH - (inches + c.b) * 72;

function roundedRectPath(w: number, h: number, r: number) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  if (!r) return `M0 0H${w}V${h}H0Z`;
  return `M${r} 0H${w - r}A${r} ${r} 0 0 1 ${w} ${r}V${h - r}A${r} ${r} 0 0 1 ${w - r} ${h}H${r}A${r} ${r} 0 0 1 0 ${h - r}V${r}A${r} ${r} 0 0 1 ${r} 0Z`;
}

// ---- tiny SVG reader for our own vector art (GHS pictograms) ----

interface SvgShape {
  d: string;
  fill: string | null;
  stroke: string | null;
  strokeWidth: number;
}

const attrs = (s: string) =>
  Object.fromEntries([...s.matchAll(/([\w:-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));

export function parseSvg(svg: string): {
  vbW: number;
  vbH: number;
  shapes: SvgShape[];
  texts: { x: number; y: number; size: number; text: string; fill: string }[];
} {
  const root = attrs(svg.match(/<svg([^>]*)>/)?.[1] ?? "");
  const vb = (root["viewBox"] ?? "0 0 100 100").split(/[\s,]+/).map(Number);
  const inherit = {
    fill: root["fill"] ?? "#000",
    stroke: root["stroke"] ?? "none",
    sw: Number(root["stroke-width"] ?? 1),
  };
  const shapes: SvgShape[] = [];
  const texts: { x: number; y: number; size: number; text: string; fill: string }[] = [];
  for (const m of svg.matchAll(
    /<(path|line|circle|rect|polygon|polyline|text)\b([^>]*?)(\/>|>([^<]*)<\/\1>|>)/g,
  )) {
    const tag = m[1];
    const a = attrs(m[2] ?? "");
    const n = (k: string) => Number(a[k] ?? 0);
    let d = "";
    if (tag === "path") d = a["d"] ?? "";
    else if (tag === "line") d = `M${n("x1")} ${n("y1")}L${n("x2")} ${n("y2")}`;
    else if (tag === "circle") {
      const [cx, cy, r] = [n("cx"), n("cy"), n("r")];
      d = `M${cx - r} ${cy}A${r} ${r} 0 1 0 ${cx + r} ${cy}A${r} ${r} 0 1 0 ${cx - r} ${cy}Z`;
    } else if (tag === "rect") {
      const [x, y, w, h, rx] = [n("x"), n("y"), n("width"), n("height"), n("rx")];
      d = roundedRectPath(w, h, rx).replace(
        /([MHVLA])([^MHVLAZ]*)/g,
        (_s, c: string, rest: string) => {
          // shift the path (built at 0,0) to x,y
          const v = rest
            .trim()
            .split(/[\s,]+/)
            .filter(Boolean)
            .map(Number);
          if (c === "M" || c === "L") return `${c}${(v[0] ?? 0) + x} ${(v[1] ?? 0) + y}`;
          if (c === "H") return `H${(v[0] ?? 0) + x}`;
          if (c === "V") return `V${(v[0] ?? 0) + y}`;
          return `A${v[0]} ${v[1]} ${v[2]} ${v[3]} ${v[4]} ${(v[5] ?? 0) + x} ${(v[6] ?? 0) + y}`;
        },
      );
    } else if (tag === "polygon" || tag === "polyline") {
      const pts = (a["points"] ?? "")
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      for (let i = 0; i + 1 < pts.length; i += 2) d += `${i ? "L" : "M"}${pts[i]} ${pts[i + 1]}`;
      if (tag === "polygon") d += "Z";
    } else if (tag === "text") {
      texts.push({
        x: n("x"),
        y: n("y"),
        size: Number(a["font-size"] ?? 12),
        text: (m[4] ?? "").trim(),
        fill: a["fill"] ?? "#000",
      });
      continue;
    }
    const fill = a["fill"] ?? (tag === "line" || tag === "polyline" ? "none" : inherit.fill);
    const stroke = a["stroke"] ?? inherit.stroke;
    shapes.push({
      d,
      fill: fill === "none" ? null : fill,
      stroke: stroke === "none" ? null : stroke,
      strokeWidth: Number(a["stroke-width"] ?? inherit.sw),
    });
  }
  return { vbW: vb[2] ?? 100, vbH: vb[3] ?? 100, shapes, texts };
}

function drawSvgOp(c: Ctx, op: Extract<Op, { kind: "svg" }>) {
  const art = parseSvg(op.svg);
  // fit the viewBox into the op box (xMidYMid meet)
  const k = Math.min(op.w / art.vbW, op.h / art.vbH) * 72; // points per svg unit
  const ox = (op.w * 72 - art.vbW * k) / 2;
  const oy = (op.h * 72 - art.vbH * k) / 2;
  const cx = X(c, op.x + op.w / 2);
  const cy = Y(c, op.y + op.h / 2);
  const rot = op.rotate ?? 0;
  c.page.pushOperators(pushGraphicsState());
  if (rot) {
    // rotate about the box centre; SVG rotate(+) is clockwise, PDF (+) is counter-clockwise
    const t = (-rot * Math.PI) / 180;
    const [cos, sin] = [Math.cos(t), Math.sin(t)];
    c.page.pushOperators(
      concatTransformationMatrix(
        cos,
        sin,
        -sin,
        cos,
        cx - cos * cx + sin * cy,
        cy - sin * cx - cos * cy,
      ),
    );
  }
  const x0 = X(c, op.x) + ox;
  const y0 = Y(c, op.y) - oy;
  for (const s of art.shapes) {
    c.page.drawSvgPath(s.d, {
      x: x0,
      y: y0,
      scale: k,
      ...(s.fill ? { color: hex(s.fill) } : {}),
      ...(s.stroke
        ? { borderColor: hex(s.stroke), borderWidth: s.strokeWidth }
        : { borderWidth: 0 }),
      ...(s.stroke ? { borderLineCap: 1 } : {}),
    });
  }
  for (const t of art.texts) {
    const size = t.size * k;
    const w = c.bold.widthOfTextAtSize(t.text, size);
    c.page.drawText(encodable(c.bold, t.text), {
      x: x0 + t.x * k - w / 2,
      y: y0 - t.y * k,
      size,
      font: c.bold,
      color: hex(t.fill),
    });
  }
  c.page.pushOperators(popGraphicsState());
}

async function imageFor(doc: PDFDocument, c: Ctx, href: string): Promise<PDFImage | null> {
  const hit = c.images.get(href);
  if (hit) return hit;
  let img: PDFImage | null = null;
  if (href.startsWith("data:image/png")) img = await doc.embedPng(href);
  else if (href.startsWith("data:image/jpeg") || href.startsWith("data:image/jpg"))
    img = await doc.embedJpg(href);
  else if (typeof document !== "undefined") {
    // anything else (webp, svg, gif): rasterise in the browser to PNG
    const el = new Image();
    el.src = href;
    await el.decode();
    const canvas = document.createElement("canvas");
    canvas.width = el.naturalWidth || 1200;
    canvas.height = el.naturalHeight || 1200;
    canvas.getContext("2d")?.drawImage(el, 0, 0, canvas.width, canvas.height);
    img = await doc.embedPng(canvas.toDataURL("image/png"));
  }
  if (img) c.images.set(href, img);
  return img;
}

async function drawOp(doc: PDFDocument, c: Ctx, op: Op) {
  switch (op.kind) {
    case "rect": {
      c.page.drawSvgPath(roundedRectPath(op.w * 72, op.h * 72, (op.radius ?? 0) * 72), {
        x: X(c, op.x),
        y: Y(c, op.y),
        ...(op.fill ? { color: hex(op.fill) } : {}),
        ...(op.stroke
          ? { borderColor: hex(op.stroke), borderWidth: op.strokePt ?? 0.5 }
          : { borderWidth: 0 }),
      });
      return;
    }
    case "text": {
      const font = op.italic ? (op.bold ? c.boldItalic : c.italic) : op.bold ? c.bold : c.regular;
      c.page.drawText(encodable(font, op.text), {
        x: X(c, op.x),
        y: Y(c, op.y),
        size: op.size,
        font,
        color: hex(op.color),
      });
      return;
    }
    case "line":
      c.page.drawLine({
        start: { x: X(c, op.x1), y: Y(c, op.y1) },
        end: { x: X(c, op.x2), y: Y(c, op.y2) },
        thickness: op.strokePt,
        color: hex(op.stroke),
      });
      return;
    case "svg":
      drawSvgOp(c, op);
      return;
    case "image": {
      const img = await imageFor(doc, c, op.href);
      if (img)
        c.page.drawImage(img, {
          x: X(c, op.x),
          y: Y(c, op.y + op.h),
          width: op.w * 72,
          height: op.h * 72,
        });
      return;
    }
  }
}

export interface PdfOptions {
  /** draw the trim line as a 0.25 pt magenta stroke */
  cutPath: boolean;
  /** diagonal DRAFT PROOF watermark (draft label_content outside Mock mode) */
  draftWatermark: boolean;
  title: string;
  /** font files; defaults to the bundled Arimo (fetched in the browser) */
  fonts?: LabelFontBytes;
}

export async function labelsToPdf(labels: ResolvedLabel[], opts: PdfOptions): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(opts.title);
  doc.setCreator("CDI Label Studio");
  doc.registerFontkit(fontkit);
  const f = opts.fonts ?? (await loadLabelFonts());
  const regular = await doc.embedFont(f.regular, { subset: true });
  const bold = await doc.embedFont(f.bold, { subset: true });
  const italic = await doc.embedFont(f.italic, { subset: true });
  const boldItalic = await doc.embedFont(f.boldItalic, { subset: true });
  const images = new Map<string, PDFImage>();
  for (const label of labels) {
    const b = label.bleed;
    const pageW = (label.format.trimW + 2 * b) * 72;
    const pageH = (label.format.trimH + 2 * b) * 72;
    const page = doc.addPage([pageW, pageH]);
    // TrimBox / BleedBox so prepress tools know where the cut is
    page.setBleedBox(0, 0, pageW, pageH);
    page.setTrimBox(b * 72, b * 72, label.format.trimW * 72, label.format.trimH * 72);
    const c: Ctx = { page, pageH, b, regular, bold, italic, boldItalic, images };
    for (const z of label.zones) for (const op of z.ops) await drawOp(doc, c, op);
    await drawOp(doc, c, label.stamp);
    if (opts.draftWatermark) {
      const text = "DRAFT PROOF - NOT FOR PRINT";
      const ang = Math.atan2(pageH, pageW);
      const size = (0.75 * Math.hypot(pageW, pageH)) / bold.widthOfTextAtSize(text, 1);
      const w = bold.widthOfTextAtSize(text, size);
      page.drawText(text, {
        x: pageW / 2 - (Math.cos(ang) * w) / 2 + (Math.sin(ang) * size) / 3,
        y: pageH / 2 - (Math.sin(ang) * w) / 2 - (Math.cos(ang) * size) / 3,
        size,
        font: bold,
        color: rgb(0.89, 0.1, 0.1),
        opacity: 0.28,
        rotate: degrees((ang * 180) / Math.PI),
      });
    }
    if (opts.cutPath) {
      page.drawSvgPath(
        roundedRectPath(
          label.format.trimW * 72,
          label.format.trimH * 72,
          label.format.cornerRadius * 72,
        ),
        {
          x: b * 72,
          y: pageH - b * 72,
          borderColor: hex(PRINT.cutPath.color),
          borderWidth: PRINT.cutPath.strokePt,
        },
      );
    }
  }
  return doc.save();
}
