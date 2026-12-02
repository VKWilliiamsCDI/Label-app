import { Encodings, Font, FontNames } from "@pdf-lib/standard-fonts";
import type { Box, Op } from "./engine";

/**
 * Text measuring and line breaking. Lines are broken HERE, once, with Helvetica
 * metrics, and every renderer draws the lines it is given — so the preview, the
 * PDF and the PPTX break in the same places. The preview draws with Arimo / Arial,
 * which share Helvetica's widths; the PDF exporter will embed Arimo.
 */

const REGULAR = Font.load(FontNames.Helvetica);
const BOLD = Font.load(FontNames.HelveticaBold);
const widthCache = new Map<string, number>();

/** width of one character in 1/1000 em */
function glyphWidth(ch: string, bold: boolean): number {
  const key = (bold ? "b" : "r") + ch;
  const hit = widthCache.get(key);
  if (hit !== undefined) return hit;
  const font = bold ? BOLD : REGULAR;
  const cp = ch.codePointAt(0) ?? 32;
  let w = 556; // average Helvetica digit width for anything WinAnsi can't encode (≤, ®…)
  if (Encodings.WinAnsi.canEncodeUnicodeCodePoint(cp)) {
    w = font.getWidthOfGlyph(Encodings.WinAnsi.encodeUnicodeCodePoint(cp).name) ?? 556;
  }
  widthCache.set(key, w);
  return w;
}

/** width in inches */
export function measure(text: string, sizePt: number, bold = false): number {
  let units = 0;
  for (const ch of text) units += glyphWidth(ch, bold);
  return (units / 1000) * (sizePt / 72);
}

export interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  color?: string;
}

export interface Para {
  runs: Run[];
  /** pt at scale 1 */
  size: number;
  /** line height as a multiple of size */
  leading?: number;
  align?: "left" | "center" | "right";
  /** left indent, inches, all lines */
  indent?: number;
  /** pt */
  spaceBefore?: number;
  /** pt */
  spaceAfter?: number;
  /** right-aligned on the paragraph's last line, e.g. a GA percent */
  right?: Run;
  /** dot leader between the text and `right` */
  leader?: boolean;
  /** never wrap: one line (or one per "\n"); too wide counts as not fitting, so it shrinks */
  noWrap?: boolean;
  /** a filled (pill) background behind the paragraph, full width of the block; pads in inches */
  bg?: { fill: string; radius?: number; padX?: number; padY?: number };
  /** a hairline under the paragraph (GA rows) */
  rule?: { color: string; weightPt?: number };
  /** consecutive paragraphs with the same group id share one filled panel that grows with them */
  group?: { id: string; fill: string; radius?: number; pad?: number };
  /** in a flow, start a new column rather than end one with this paragraph (headings) */
  keepWithNext?: boolean;
}

export interface TextBlock {
  box: Box;
  paras: Para[];
  valign?: "top" | "middle" | "bottom";
  color: string;
}

interface Word {
  text: string; // includes trailing space, if any
  bold: boolean;
  italic?: boolean | undefined;
  color?: string | undefined;
}

function words(runs: Run[]): Word[] {
  const out: Word[] = [];
  for (const r of runs) {
    for (const piece of r.text.split(/(?<=\s)/)) {
      if (piece) out.push({ text: piece, bold: !!r.bold, italic: r.italic, color: r.color });
    }
  }
  return out;
}

/** hard-break a word that is wider than the line on its own */
function splitLong(w: Word, max: number, size: number): Word[] {
  const parts: Word[] = [];
  let cur = "";
  for (const ch of w.text) {
    if (cur && measure(cur + ch, size, w.bold) > max) {
      parts.push({ ...w, text: cur });
      cur = ch;
    } else cur += ch;
  }
  if (cur) parts.push({ ...w, text: cur });
  return parts;
}

function wrap(para: Para, width: number, size: number): Word[][] {
  const lines: Word[][] = [];
  let line: Word[] = [];
  let lineW = 0;
  for (const raw of words(para.runs)) {
    const ws =
      measure(raw.text.trimEnd(), size, raw.bold) > width ? splitLong(raw, width, size) : [raw];
    for (const w of ws) {
      // a hard newline in the text starts a new line
      const parts = w.text.split("\n");
      parts.forEach((part, i) => {
        if (i > 0) {
          lines.push(line);
          line = [];
          lineW = 0;
        }
        if (!part) return;
        const piece = { ...w, text: part };
        const visible = measure(part.trimEnd(), size, w.bold);
        if (line.length && lineW + visible > width + 1e-6) {
          lines.push(line);
          line = [];
          lineW = 0;
          if (!part.trim()) return; // don't start a line with a space
        }
        line.push(piece);
        lineW += measure(part, size, w.bold);
      });
    }
  }
  if (line.length || !lines.length) lines.push(line);
  return lines;
}

const lineWidth = (line: Word[], size: number) => {
  let w = 0;
  line.forEach((word, i) => {
    w += measure(i === line.length - 1 ? word.text.trimEnd() : word.text, size, word.bold);
  });
  return w;
};

/**
 * Lay out paragraphs in a box at `scale`. Returns positioned text ops and the
 * height used (inches). Baselines sit 0.8 em below the top of each line slot,
 * plus half the extra leading.
 */
export function layoutBlock(
  block: TextBlock,
  scale: number,
  /** no paragraph is scaled below this (one already smaller stays as set) */
  minPt = 0,
): { ops: Op[]; height: number; overWidth: boolean } {
  const { box } = block;
  const ops: Op[] = [];
  let y = 0;
  let overWidth = false;
  let open: {
    id: string;
    fill: string;
    radius: number;
    pad: number;
    y0: number;
    at: number;
  } | null = null;
  const closeGroup = () => {
    if (!open) return;
    y += open.pad;
    ops.splice(open.at, 0, {
      kind: "rect",
      x: box.x,
      y: box.y + open.y0,
      w: box.w,
      h: y - open.y0,
      fill: open.fill,
      radius: open.radius,
    });
    open = null;
  };
  block.paras.forEach((p, pi) => {
    const size = Math.max(p.size * scale, Math.min(p.size, minPt));
    const lh = (size * (p.leading ?? 1.18)) / 72;
    const indent = p.indent ?? 0;
    if (open && open.id !== p.group?.id) closeGroup();
    if (pi > 0) y += ((p.spaceBefore ?? 0) * scale) / 72;
    if (p.group && !open) {
      open = {
        id: p.group.id,
        fill: p.group.fill,
        radius: p.group.radius ?? 0,
        pad: p.group.pad ?? 0.08,
        y0: y,
        at: ops.length,
      };
      y += open.pad;
    }
    const gPad = p.group ? (p.group.pad ?? 0.08) : 0;
    const padX = (p.bg?.padX ?? 0) + gPad;
    const padY = p.bg ? (p.bg.padY ?? 0) * scale : 0;
    const left = box.x + indent + padX;
    const inner = box.w - indent - 2 * padX;
    const bgAt = ops.length;
    const y0 = y;
    y += padY;
    const rightW = p.right ? measure(p.right.text, size, !!p.right.bold) : 0;
    const gap = p.right ? measure("  ", size) : 0;
    const width = inner - (p.right ? rightW + gap : 0);
    const lines = wrap(p, p.noWrap ? Infinity : width, size);
    lines.forEach((line, li) => {
      const baseline = box.y + y + (size * 0.8) / 72 + (lh - size / 72) / 2;
      const w = lineWidth(line, size);
      if (w > width + 1e-6) overWidth = true;
      let x = left;
      if (p.align === "center") x = left + (inner - w) / 2;
      if (p.align === "right") x = left + inner - w;
      // one op per same-style run on the line, not per word
      let i = 0;
      while (i < line.length) {
        const first = line[i] as Word;
        let text = "";
        while (
          i < line.length &&
          (line[i] as Word).bold === first.bold &&
          (line[i] as Word).italic === first.italic &&
          (line[i] as Word).color === first.color
        ) {
          text += (line[i] as Word).text;
          i++;
        }
        const drawn = i === line.length ? text.trimEnd() : text;
        if (drawn.trim()) {
          ops.push({
            kind: "text",
            x,
            y: baseline,
            text: drawn,
            size,
            bold: first.bold,
            ...(first.italic ? { italic: true } : {}),
            color: first.color ?? block.color,
          });
        }
        x += measure(text, size, first.bold);
      }
      if (p.right && li === lines.length - 1) {
        const rx = left + inner - rightW;
        if (p.leader) {
          const dot = measure(".", size);
          const start = left + w + dot;
          const n = Math.floor((rx - start - dot) / dot);
          if (n > 1)
            ops.push({
              kind: "text",
              x: start,
              y: baseline,
              text: ".".repeat(n),
              size,
              bold: false,
              color: block.color,
            });
        }
        ops.push({
          kind: "text",
          x: rx,
          y: baseline,
          text: p.right.text,
          size,
          bold: !!p.right.bold,
          color: p.right.color ?? block.color,
        });
      }
      y += lh;
    });
    y += padY;
    if (p.bg) {
      ops.splice(bgAt, 0, {
        kind: "rect",
        x: box.x + indent,
        y: box.y + y0,
        w: box.w - indent,
        h: y - y0,
        fill: p.bg.fill,
        radius: Math.min(p.bg.radius ?? 0, (y - y0) / 2),
      });
    }
    if (p.rule) {
      const ry = box.y + y + 0.5 / 72;
      ops.push({
        kind: "line",
        x1: box.x + indent + gPad,
        y1: ry,
        x2: box.x + box.w - gPad,
        y2: ry,
        stroke: p.rule.color,
        strokePt: p.rule.weightPt ?? 0.5,
      });
      y += 1.5 / 72;
    }
    y += ((p.spaceAfter ?? 0) * scale) / 72;
  });
  closeGroup();
  // vertical alignment
  const slack = box.h - y;
  if (slack > 0 && block.valign && block.valign !== "top") {
    const dy = block.valign === "middle" ? slack / 2 : slack;
    for (const op of ops) {
      if (op.kind === "line") {
        op.y1 += dy;
        op.y2 += dy;
      } else op.y += dy;
    }
  }
  return { ops, height: y, overWidth };
}

/**
 * Shrink to fit: the largest scale (1 → down in 2% steps) at which every block
 * fits its box, never letting any paragraph go under `minPt`. If it still
 * doesn't fit at the floor, the zone is drawn at the floor and flagged.
 */
export function fitBlocks(
  blocks: TextBlock[],
  minPt: number,
): { ops: Op[]; scale: number; overflow: boolean; need: number } {
  // as fitFlow: shrink until the most common size reaches minPt; nothing goes under it
  const counts = new Map<number, number>();
  for (const b of blocks)
    for (const p of b.paras) counts.set(p.size, (counts.get(p.size) ?? 0) + 1);
  const body = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? minPt;
  const floor = body > 0 ? Math.min(1, minPt / body) : 1;
  let scale = 1;
  for (;;) {
    const laid = blocks.map((b) => layoutBlock(b, scale, minPt));
    const fits = laid.every(
      (l, i) => !l.overWidth && l.height <= (blocks[i] as TextBlock).box.h + 1e-6,
    );
    if (fits || scale <= floor + 1e-9) {
      // how much of its box the tallest block needs (1 = exactly full)
      const need = Math.max(
        ...laid.map((l, i) => l.height / Math.max(1e-6, (blocks[i] as TextBlock).box.h)),
      );
      return { ops: laid.flatMap((l) => l.ops), scale, overflow: !fits, need };
    }
    scale = Math.max(floor, scale - 0.02);
  }
}

// ---------------------------------------------------------------------------
// Flow: one run of paragraphs poured through several column boxes in order,
// like linked text frames. Plain paragraphs split between columns at a line
// break; grouped paragraphs (a tinted GA panel) and pill headings stay whole;
// a heading never ends a column on its own.
// ---------------------------------------------------------------------------

function wordsToRuns(ws: Word[]): Run[] {
  const out: Run[] = [];
  for (const w of ws) {
    const last = out[out.length - 1];
    if (last && !!last.bold === w.bold && !!last.italic === !!w.italic && last.color === w.color)
      last.text += w.text;
    else
      out.push({
        text: w.text,
        ...(w.bold ? { bold: true } : {}),
        ...(w.italic ? { italic: true } : {}),
        ...(w.color ? { color: w.color } : {}),
      });
  }
  return out;
}

const splittable = (p: Para) => !p.bg && !p.group && !p.right && !p.noWrap && !p.rule;

/** first `maxLines` lines of a paragraph, and the rest (or null) */
function splitPara(p: Para, width: number, size: number, maxLines: number): [Para, Para | null] {
  const lines = wrap(p, width, size);
  if (lines.length <= maxLines) return [p, null];
  const head = wordsToRuns(lines.slice(0, maxLines).flat());
  const tail = wordsToRuns(lines.slice(maxLines).flat());
  return [
    { ...p, runs: head, spaceAfter: 0 },
    { ...p, runs: tail, spaceBefore: 0 },
  ];
}

/** consecutive paragraphs sharing a group id travel together */
function units(paras: Para[]): Para[][] {
  const out: Para[][] = [];
  for (const p of paras) {
    const last = out[out.length - 1];
    const lastGroup = last?.[0]?.group?.id;
    if (last && p.group && lastGroup === p.group.id) last.push(p);
    else out.push([p]);
  }
  return out;
}

export function layoutFlow(
  boxes: Box[],
  paras: Para[],
  color: string,
  scale: number,
  minPt = 0,
): { ops: Op[]; fits: boolean; need: number } {
  const queue = units(paras);
  const ops: Op[] = [];
  let bi = 0;
  let y = 0;
  const unitHeight = (u: Para[], w: number) =>
    layoutBlock({ box: { x: 0, y: 0, w, h: 1e6 }, paras: u, color }, scale, minPt).height;
  while (queue.length && bi < boxes.length) {
    const box = boxes[bi] as Box;
    const u = queue[0] as Para[];
    const first = u[0] as Para;
    const sb = y > 0 ? ((first.spaceBefore ?? 0) * scale) / 72 : 0;
    const avail = box.h - y - sb;
    const sub: TextBlock = {
      box: { x: box.x, y: box.y + y + sb, w: box.w, h: avail },
      paras: u,
      color,
    };
    const laid = layoutBlock(sub, scale, minPt);
    // a heading must keep at least two lines of what follows in the same column
    let needAfter = 0;
    if (u.length === 1 && first.keepWithNext && queue[1]) {
      const next = queue[1][0] as Para;
      needAfter =
        ((next.spaceBefore ?? 0) * scale) / 72 +
        (2 * next.size * scale * (next.leading ?? 1.18)) / 72;
    }
    if (laid.height + needAfter <= avail + 1e-6 && !laid.overWidth) {
      ops.push(...laid.ops);
      y += sb + laid.height;
      queue.shift();
      continue;
    }
    // try to split a plain paragraph at a line break
    if (u.length === 1 && splittable(first)) {
      const size = Math.max(first.size * scale, Math.min(first.size, minPt));
      const lh = (size * (first.leading ?? 1.18)) / 72;
      const maxLines = Math.floor((avail + 1e-6) / lh);
      const width = box.w - (first.indent ?? 0);
      if (maxLines >= 2) {
        const [a, b] = splitPara(first, width, size, maxLines);
        if (b && wrap(b, width, size).length >= 1) {
          const placed = layoutBlock({ ...sub, paras: [a] }, scale, minPt);
          ops.push(...placed.ops);
          queue[0] = [b];
          bi++;
          y = 0;
          continue;
        }
      }
    }
    if (y === 0) {
      // too tall for an empty column: place it anyway (it will be flagged)
      ops.push(...laid.ops);
      queue.shift();
      bi++;
      continue;
    }
    bi++;
    y = 0;
  }
  if (!queue.length) {
    const lastBox = boxes[Math.min(bi, boxes.length - 1)] as Box;
    return {
      ops,
      fits: true,
      need: bi < boxes.length ? (bi + y / Math.max(1e-6, lastBox.h)) / boxes.length : 1,
    };
  }
  // what's left over, as a share of the total column height
  const w = (boxes[0] as Box).w;
  const left = queue.reduce((h, u) => h + unitHeight(u, w), 0);
  const total = boxes.reduce((h, b) => h + b.h, 0);
  return { ops, fits: false, need: 1 + left / Math.max(1e-6, total) };
}

/** largest scale (2% steps, never under minPt) at which the flow fits its columns */
export function fitFlow(
  boxes: Box[],
  paras: Para[],
  color: string,
  minPt: number,
): { ops: Op[]; scale: number; overflow: boolean; need: number } {
  // shrink until the body text (the most common size) reaches minPt; headings stay
  // proportionally larger and anything already at or under minPt is left alone
  const counts = new Map<number, number>();
  for (const p of paras) counts.set(p.size, (counts.get(p.size) ?? 0) + 1);
  const body = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? minPt;
  const floor = body > 0 ? Math.min(1, minPt / body) : 1;
  let scale = 1;
  for (;;) {
    const f = layoutFlow(boxes, paras, color, scale, minPt);
    if (f.fits || scale <= floor + 1e-9)
      return { ops: f.ops, scale, overflow: !f.fits, need: f.need };
    scale = Math.max(floor, scale - 0.02);
  }
}
